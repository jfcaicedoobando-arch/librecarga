import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import type { FacturapiInvoiceLike } from "../_shared/facturapiSdk.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE_SIZE = 100;

interface Args {
  supabase: SupabaseClient;
  pagoId: string;
  organizationId: string;
  facturaRemota: string;
  uuidFactura: string;
  moneda: string;
  totalFactura: number;
  local: number;
  remota: number;
  consultarRep: (id: string) => Promise<FacturapiInvoiceLike>;
  onRechazo?: (motivo: string) => void | Promise<void>;
}

function registro(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function motivoRepRemotoInvalido(rep: FacturapiInvoiceLike, ambiente: string, creadoAt: string): string | null {
  if (rep.type !== "P" || rep.status !== "canceled" || rep.cancellation_status !== "accepted"
    || rep.livemode !== (ambiente === "live")) return "cancelacion_remota_no_confirmada";
  // El SDK entrega `date` como Date; una respuesta JSON equivalente lo entrega como texto.
  const fecha = rep.date instanceof Date ? rep.date.getTime()
    : typeof rep.date === "string" ? Date.parse(rep.date) : NaN;
  if (!Number.isFinite(fecha) || fecha > Date.parse(creadoAt)) return "fecha_remota_invalida";
  return Array.isArray(rep.complements) ? null : "complementos_remotos_invalidos";
}

function documentosDeFactura(complements: unknown, uuid: string): Record<string, unknown>[] {
  const documentos: Record<string, unknown>[] = [];
  if (!Array.isArray(complements)) return documentos;
  for (const c of complements) {
    if (!registro(c) || c.type !== "pago" || !Array.isArray(c.data)) continue;
    for (const p of c.data) {
      if (!registro(p) || !Array.isArray(p.related_documents)) continue;
      for (const d of p.related_documents) {
        if (registro(d) && typeof d.uuid === "string" && d.uuid.toUpperCase() === uuid.toUpperCase()) documentos.push(d);
      }
    }
  }
  return documentos;
}

/** La evidencia viene del proveedor, no de campos editables del pago local. */
function parcialidadDelRep(rep: FacturapiInvoiceLike, args: Args, ambiente: string, creadoAt: string):
  { numero: number } | { motivo: string } {
  const motivoRemoto = motivoRepRemotoInvalido(rep, ambiente, creadoAt);
  if (motivoRemoto) return { motivo: motivoRemoto };
  const documentos = documentosDeFactura(rep.complements, args.uuidFactura);
  const [documento] = documentos;
  if (documentos.length !== 1 || documento.currency !== args.moneda
    || typeof documento.installment !== "number" || !Number.isSafeInteger(documento.installment)
    || documento.installment < 1 || documento.installment >= args.remota) {
    return { motivo: "documento_relacionado_invalido" };
  }
  return { numero: documento.installment };
}

async function cargarContexto(args: Args) {
  const { supabase, pagoId, organizationId } = args;
  const { data: pago, error: errorPago } = await supabase.from("pagos_factura")
    .select("factura_id, created_at, estado_rep")
    .eq("id", pagoId).eq("organization_id", organizationId).is("deleted_at", null)
    .is("facturapi_rep_id", null).is("uuid_rep", null).maybeSingle();
  if (errorPago) throw new Error("historial_pago_no_disponible");
  if (!pago || pago.estado_rep === "Cancelado" || !Number.isFinite(Date.parse(pago.created_at))) return null;

  const { data: factura, error: errorFactura } = await supabase.from("facturas")
    .select("uuid_fiscal, moneda, total, ambiente")
    .eq("id", pago.factura_id).eq("organization_id", organizationId)
    .eq("facturapi_id", args.facturaRemota).is("deleted_at", null)
    // RESICO conserva la secuencia que valida reservar_rep_isr; no se evade ese guard.
    .is("evaluacion_fiscal", null).maybeSingle();
  if (errorFactura) throw new Error("historial_factura_no_disponible");
  if (!factura || !facturaCoincide(factura, args)) return null;
  return { pago, factura };
}

function facturaCoincide(factura: { uuid_fiscal: string | null; moneda: string; total: number; ambiente: string | null }, args: Args) {
  return factura.uuid_fiscal?.toUpperCase() === args.uuidFactura.toUpperCase()
    && factura.moneda === args.moneda && Number(factura.total) === args.totalFactura
    && (factura.ambiente === "live" || factura.ambiente === "sandbox");
}

interface RepHistorico {
  uuid_rep: string | null;
  facturapi_rep_id: string | null;
  timbrado_rep_en: string | null;
  rep_cancelado_en: string | null;
}

function repLocalValido(rep: RepHistorico): rep is RepHistorico & { uuid_rep: string; facturapi_rep_id: string } {
  return UUID.test(rep.uuid_rep ?? "") && /^[A-Za-z0-9_-]{1,150}$/.test(rep.facturapi_rep_id ?? "")
    && typeof rep.timbrado_rep_en === "string" && typeof rep.rep_cancelado_en === "string"
    && Number.isFinite(Date.parse(rep.timbrado_rep_en)) && Number.isFinite(Date.parse(rep.rep_cancelado_en))
    && Date.parse(rep.rep_cancelado_en) >= Date.parse(rep.timbrado_rep_en) && Date.parse(rep.rep_cancelado_en) <= Date.now();
}

async function leerPagina(args: Args, contexto: NonNullable<Awaited<ReturnType<typeof cargarContexto>>>, offset: number) {
  const { pago, factura } = contexto;
  const { data, error } = await args.supabase.from("pagos_factura")
    .select("uuid_rep, facturapi_rep_id, timbrado_rep_en, rep_cancelado_en")
    .eq("factura_id", pago.factura_id).eq("organization_id", args.organizationId)
    .eq("ambiente", factura.ambiente).eq("estado_rep", "Cancelado")
    .eq("rep_cancellation_status", "accepted")
    .not("timbrado_rep_en", "is", null).not("rep_cancelado_en", "is", null)
    .lte("timbrado_rep_en", pago.created_at).order("id", { ascending: true })
    // Sin filtro deleted_at: es evidencia histórica, NO un pago vigente.
    .range(offset, offset + PAGE_SIZE - 1);
  if (error) throw new Error("historial_rep_no_disponible");
  if (!data) throw new Error("historial_rep_incompleto");
  return data;
}

function diferenciaValida(args: Args): boolean {
  const { local, remota } = args;
  return Number.isSafeInteger(local) && local >= 1 && Number.isSafeInteger(remota)
    && remota > local && UUID.test(args.uuidFactura);
}

async function rechazar(args: Args, motivo: string): Promise<null> {
  await args.onRechazo?.(motivo);
  return null;
}

/** Sólo acredita números consumidos por REP históricos cancelados; nunca suma sus cobros. */
export async function acreditarParcialidadCancelada(args: Args): Promise<string[] | null> {
  const { local, remota } = args;
  if (!diferenciaValida(args)) return rechazar(args, "diferencia_parcialidad_invalida");
  const contexto = await cargarContexto(args);
  if (!contexto) return rechazar(args, "contexto_local_no_elegible");

  const uuids = new Set<string>();
  const numeros = new Set<number>();
  const idsRemotos = new Set<string>();
  let offset = 0;
  while (true) {
    const data = await leerPagina(args, contexto, offset);
    if (data.length === 0) break;
    for (const rep of data) {
      if (!repLocalValido(rep)) return rechazar(args, "rep_local_invalido");
      const remoto = await args.consultarRep(rep.facturapi_rep_id);
      if (remoto.id !== rep.facturapi_rep_id || remoto.uuid?.toUpperCase() !== rep.uuid_rep.toUpperCase()) {
        return rechazar(args, "identidad_remota_no_coincide");
      }
      const parcialidad = parcialidadDelRep(remoto, args, contexto.factura.ambiente, contexto.pago.created_at);
      if ("motivo" in parcialidad) return rechazar(args, parcialidad.motivo);
      uuids.add(rep.uuid_rep.toUpperCase());
      idsRemotos.add(rep.facturapi_rep_id);
      numeros.add(parcialidad.numero);
    }
    if (uuids.size > remota - local) return rechazar(args, "exceso_rep_cancelados");
    offset += data.length;
  }
  return uuids.size === remota - local && idsRemotos.size === uuids.size && numeros.size === uuids.size
    ? [...uuids]
    : rechazar(args, "rep_cancelados_no_explican_diferencia");
}