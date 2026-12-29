import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import type { FacturapiAmbiente } from "../_shared/facturapiAuth.ts";
import { registrarBitacoraEdge } from "../_shared/bitacora.ts";
import { correspondeAcuseRep } from "../_shared/acuseSustitucionRep.ts";
import { comprobarIdentidadRep, estadoSustitucionRep, vigenteSustituto } from "../_shared/estadoSustitucionRep.ts";
import { consultarCancelacion, type ReconcileCtx } from "./ejecutar.ts";
import { acumularOutcome, descargarAcuse } from "./reconcile.ts";
import { avisarSustitucion } from "./avisoSustitucion.ts";

export interface SustitucionPendiente {
  id: string; organization_id: string; pago_id: string; factura_id: string;
  original: string; proveedor_original: string; sustituto: string; proveedor_nuevo: string;
  revision: string; ambiente: FacturapiAmbiente; cancela: string; serie: string | null; folio: number;
}

interface Fila extends Omit<SustitucionPendiente, "factura_id" | "ambiente"> {
  pago: Pick<SustitucionPendiente, "factura_id" | "ambiente" | "organization_id"> & {
    uuid_rep: string; facturapi_rep_id: string;
  };
}

// No actualizar el cursor del cobro: cambiaría su versión y bloquearía el canje.
// Cada media hora cambia el primer candidato, incluso si se agota el tiempo a mitad del lote.
export async function cargarSustituciones(db: SupabaseClient, limite: number, ahora = Date.now()) {
  const consulta = () => db.from("sustituciones_rep")
    .select("id,organization_id,pago_id,original,proveedor_original,sustituto,proveedor_nuevo,revision,cancela,serie,folio," +
      "pago:pagos_factura!inner(factura_id,ambiente,organization_id,uuid_rep,facturapi_rep_id)", { count: "exact" })
    .eq("fase", "cancelando").eq("pago.estado_rep", "Timbrado").eq("pago.rep_cancellation_status", "none")
    .is("pago.deleted_at", null).is("pago.rep_cancelado_en", null)
    .order("solicitado").order("id");
  const inicio = await consulta().limit(limite).overrideTypes<Fila[], { merge: false }>();
  if (inicio.error) throw new Error("lectura_sustituciones");
  const total = inicio.count ?? inicio.data.length;
  if (!total) return [];
  const salto = Math.floor(ahora / 1_800_000) % total;
  let filas = inicio.data.slice(salto);
  if (total > limite && salto > 0) {
    const pagina = await consulta().range(salto, salto + limite - 1).overrideTypes<Fila[], { merge: false }>();
    if (pagina.error) throw new Error("pagina_sustituciones");
    filas = pagina.data;
  }
  const lote = new Map<string, SustitucionPendiente>();
  for (const { pago, ...s } of [...filas, ...inicio.data]) {
    if (lote.size >= limite) break;
    if (pago.organization_id !== s.organization_id || pago.uuid_rep?.toUpperCase() !== s.original.toUpperCase()
      || pago.facturapi_rep_id !== s.proveedor_original || !["live", "sandbox"].includes(pago.ambiente)) continue;
    lote.set(s.id, { ...s, ambiente: pago.ambiente, factura_id: pago.factura_id });
  }
  return [...lote.values()];
}

async function consultar(ctx: ReconcileCtx, id: string, uuid: string) {
  if (!ctx.facturapiOrgId || !/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error("identidad");
  const rep = await consultarCancelacion(ctx, id);
  return comprobarIdentidadRep(rep, id, uuid, ctx.ambiente, ctx.facturapiOrgId);
}

async function respaldar(ctx: ReconcileCtx, s: SustitucionPendiente, fetchFn: typeof fetch) {
  // Dos lecturas en paralelo, cada una con tope de 12 s. No guardar sin cotejar ambas.
  const [nuevo, acuse] = await Promise.all([
    consultar(ctx, s.proveedor_nuevo, s.sustituto),
    descargarAcuse(s.proveedor_original, ctx.apiKey, fetchFn),
  ]);
  if (acuse.status.startsWith("error_")) throw new Error("descarga_acuse");
  if (!vigenteSustituto(nuevo, s.id) || !acuse.xml || !correspondeAcuseRep(acuse.xml, s.original)) return null;
  const ruta = s.organization_id + "/rep/" + s.original.toUpperCase() + "-acuse.xml";
  const { error } = await ctx.supabase.storage.from("facturas").upload(ruta, new TextEncoder().encode(acuse.xml),
    { contentType: "application/xml", upsert: true });
  if (error) throw new Error("respaldo_acuse");
  return ruta;
}

async function revisar(ctx: ReconcileCtx, s: SustitucionPendiente, fetchFn: typeof fetch) {
  if (ctx.orgId !== s.organization_id || ctx.ambiente !== s.ambiente) throw new Error("identidad");
  const original = await consultar(ctx, s.proveedor_original, s.original);
  const estado = estadoSustitucionRep(original, s.sustituto);
  if (estado === "pending" || estado === "verifying" || estado === "inconclusa") return estado;
  const acuse = estado === "accepted" ? await respaldar(ctx, s, fetchFn) : null;
  if (estado === "accepted" && !acuse) return "inconclusa";
  // El trigger valida versión, periodo y factura, y sólo él puede cambiar el REP del cobro.
  const cambios = acuse ? { fase: "finalizada", acuse, cerrado: new Date().toISOString() } : { fase: "rechazada" };
  const { data, error } = await ctx.supabase.from("sustituciones_rep").update(cambios)
    .eq("id", s.id).eq("organization_id", ctx.orgId).eq("pago_id", s.pago_id).eq("fase", "cancelando")
    .eq("revision", s.revision).eq("original", s.original).eq("sustituto", s.sustituto)
    .eq("proveedor_original", s.proveedor_original).eq("proveedor_nuevo", s.proveedor_nuevo)
    .select("id").maybeSingle();
  if (error) throw new Error("transicion");
  if (!data) return "concurrente";
  await avisarSustitucion(ctx.supabase, s, estado);
  return estado;
}

// Conserva la primera observación y los cambios, incluso cuando pg_net deja de esperar
// la respuesta HTTP. No llenar la bitácora con el mismo pendiente cada media hora.
async function registrarCambio(ctx: ReconcileCtx, s: SustitucionPendiente, resultado: Awaited<ReturnType<typeof revisar>>) {
  if (resultado === "concurrente") return;
  const accion = "facturapi_sustitucion_rep_async";
  if (resultado === "pending" || resultado === "verifying" || resultado === "inconclusa") {
    const { data, error } = await ctx.supabase.from("bitacora_actividad").select("detalles")
      .eq("organization_id", ctx.orgId).eq("entidad_id", s.id).eq("accion", accion)
      .order("created_at", { ascending: false }).limit(1).abortSignal(AbortSignal.timeout(2_000)).maybeSingle();
    if (error) throw new Error("lectura_bitacora");
    if (data?.detalles?.resultado === resultado) return;
  }
  await registrarBitacoraEdge(ctx.supabase, { organizationId: ctx.orgId, usuarioId: null, modulo: "facturacion",
    accion, entidadId: s.id, detalles: { pago_id: s.pago_id, resultado, via: "cron_reconciliacion" } });
}

export async function reconciliarSustitucion(ctx: ReconcileCtx, s: SustitucionPendiente, fetchFn = fetch): Promise<void> {
  const { resumen } = ctx;
  resumen.revisadas++;
  resumen.sustituciones ??= {};
  try {
    const resultado = await revisar(ctx, s, fetchFn);
    resumen.sustituciones[resultado] = (resumen.sustituciones[resultado] ?? 0) + 1;
    acumularOutcome(resumen, resultado === "accepted" || resultado === "rejected" || resultado === "expired"
      ? resultado : "no_change");
    console.info("[reconciliar-cancelaciones] sustitucion_rep", { id: s.id, resultado });
    await registrarCambio(ctx, s, resultado).catch(() =>
      console.warn("[reconciliar-cancelaciones] bitacora sustitucion_rep", { id: s.id }));
  } catch {
    resumen.errores++;
    resumen.sustituciones.error = (resumen.sustituciones.error ?? 0) + 1;
    console.error("[reconciliar-cancelaciones] error sustitucion_rep", { id: s.id });
  }
}
