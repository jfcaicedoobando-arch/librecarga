import { z } from "zod";
import { clienteConciliacion } from "@/services/conciliacion2027";
import { consultarAG06, decidirAG06 } from "@/services/ag06";
import { supabase } from "@/integrations/supabase/client";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { toDbJson } from "@/lib/supabase/cast";
import { centavos, resto, type Linea } from "../domain/evidencia";
import { comprobarAplicacion, verificarAnticipo, type VistaAnticipo } from "./anticipoHistorico";

export interface OrigenPago { cuenta: string; linea: Linea; moneda: string }
export interface CapturaPago {
  folio: string; importe: string; tipoCambio: string; motivo: string; soporte: string;
}

const vista = z.object({
  accion: z.literal("pago_historico"), estado: z.literal("propuesta"), version: z.string().regex(/^[a-f0-9]{64}$/),
  cuenta: z.guid(), linea: z.guid(), fecha: z.string(), statementId: z.guid(), versionDocumento: z.number(),
  factura: z.guid(), documento: z.string(), folioInterno: z.string(), tercero: z.string(),
  importe: z.number().positive(), moneda: z.enum(["USD", "MXN"]), tipoCambio: z.number().positive(),
  importeBanco: z.number().negative(), pendienteBanco: z.number().positive(), remanenteBanco: z.number().nonnegative(),
  motivo: z.string(), soporte: z.string(), saldo: z.number(), saldoFinal: z.number(),
  cartera: z.number().positive(), carteraFinal: z.number().nonnegative(),
});
const acuse = z.object({
  estado: z.literal("registrado"), pago: z.guid(), movimiento: z.guid(), vinculo: z.guid(), linea: z.guid(),
  factura: z.guid(), importe: z.number().positive(), remanenteBanco: z.number().nonnegative(),
});
export type VistaPago = z.infer<typeof vista>;
export interface RevisionPago {
  resumen: VistaPago | VistaAnticipo;
  datos: Record<string, unknown>;
  clave: string;
  versionMcp?: string;
}

const mensaje: Record<string, string> = {
  LC_PAGO_VERSION: "Los datos de la factura o del banco cambiaron. Actualiza la conciliación y revisa el pago de nuevo.",
  MCP_VERSION: "La versión del estado de cuenta cambió. Actualiza el mes.",
  MCP_CLAVE: "La solicitud ya existe. Consulta el historial del pago antes de volver a intentarlo.",
  MCP_PERIODO: "Elige un cargo anterior a hoy, de un periodo abierto y posterior a la apertura de la cuenta.",
  MCP_FACTURA: "Comprueba la vigencia y aprobación de la factura, su moneda, fecha de emisión y saldo pendiente.",
  MCP_EXISTENTE: "Ya existe un pago o un cargo que podría corresponder a esta orden. Revisa el auxiliar antes de continuar.",
  LC_PAGO_PAUSA: "El registro histórico requiere la integración contable en pausa. Consulta a Contabilidad.",
  LC_BANCO_EXCESO: "Este pago supera el importe pendiente del banco. Actualiza la distribución.",
  MCP_AMBIGUA: "Resuelve la aclaración o revisa la clasificación de la línea bancaria antes de continuar.",
  MCP_IMPORTE: "Verifica el importe, el tipo de cambio y la referencia del cargo bancario.",
  LC_PAGO_PERMISO: "Consulta a un responsable con permisos de Tesorería en esta empresa.",
};

export class ErrorHistorico extends Error {}

async function solicitar(org: string, datos: object, confirmar?: RevisionPago) {
  const { data, error } = await clienteConciliacion().rpc("ag06_pago_historico", {
    p_org: org, p_datos: toDbJson(datos), p_version: confirmar?.resumen.version ?? null,
    p_clave: confirmar?.clave ?? null, p_revisado: Boolean(confirmar),
  });
  if (error) throw new ErrorHistorico(mensaje[error.message] ??
    "No se pudo verificar el resultado. Revisa la factura y el historial del banco antes de reintentar.");
  return data;
}

export function verificarPago(origen: OrigenPago, respuesta: unknown) {
  const r = vista.parse(respuesta);
  const l = origen.linea;
  if (r.cuenta !== origen.cuenta || r.linea !== l.id || r.moneda !== origen.moneda || r.fecha !== l.fecha ||
    r.statementId !== l.statementId || r.versionDocumento !== l.version || r.importeBanco !== l.importe ||
    centavos(r.pendienteBanco) !== resto(l) || centavos(r.importe) + centavos(r.remanenteBanco) !== resto(l)) {
    throw new ErrorHistorico("La propuesta ya no corresponde al cargo seleccionado. Actualiza la conciliación.");
  }
  return r;
}

export async function revisarPropuesta(id: string, origen: OrigenPago): Promise<{ revision?: RevisionPago; estado?: string }> {
  const p = await consultarAG06(id);
  const anticipo = p.accion === "anticipo_proveedor";
  if (p.id !== id || (!anticipo && p.accion !== "pago_historico") || p.resumen.linea !== origen.linea.id || p.resumen.cuenta !== origen.cuenta) {
    throw new ErrorHistorico("La propuesta corresponde a otra línea o cuenta. Revisa el enlace.");
  }
  if (p.estado === "registrada") return { estado: anticipo
    ? "Anticipo ya aplicado. Revisa las compras y el vínculo en el banco."
    : "Pago histórico ya registrado. Revisa el vínculo en la línea bancaria." };
  if (p.estado === "rechazada") return { estado: "Propuesta rechazada. No se registró ningún pago." };
  if (p.estado !== "pendiente") {
    const aviso = new ErrorHistorico("La propuesta venció o cambió. Solicita una nueva con los datos actuales.");
    throw Object.assign(aviso, { expected: true });
  }
  const resumen = anticipo ? verificarAnticipo(origen, p.resumen) : verificarPago(origen, p.resumen);
  if (!resumen) throw new ErrorHistorico("El reparto del anticipo cambió. Revisa las compras y el cargo bancario.");
  return { revision: { resumen, clave: id, versionMcp: p.version, datos: p.datos } };
}

export async function revisarPago(origen: OrigenPago, campos: CapturaPago): Promise<RevisionPago> {
  const sesion = captureAuthOperationScope();
  const org = sesion.organizationId;
  if (!org) throw new ErrorHistorico("Selecciona la empresa.");
  const { data, error } = await supabase.from("proveedor_facturas").select("id").eq("organization_id", org)
    .eq("folio_interno", campos.folio.trim()).is("deleted_at", null).maybeSingle();
  sesion.assertCurrent();
  if (error) throw new ErrorHistorico("No se pudo consultar la factura. Vuelve a revisar el folio.");
  if (!data) throw new ErrorHistorico("Folio interno no encontrado. Consulta las facturas de Compras.");
  const { linea: l } = origen;
  const datos = {
    cuenta: origen.cuenta, statementId: l.statementId, version: l.version, linea: l.id, factura: data.id,
    importe: Number(campos.importe), tipoCambio: origen.moneda === "USD" ? Number(campos.tipoCambio) : 1,
    soporte: campos.soporte.trim(), motivo: campos.motivo.trim(),
  };
  const resumen = verificarPago(origen, await solicitar(org, datos));
  sesion.assertCurrent();
  if (resumen.factura !== data.id || resumen.importe !== datos.importe || resumen.tipoCambio !== datos.tipoCambio) {
    throw new ErrorHistorico("La factura cambió. Revisa de nuevo el folio y el importe.");
  }
  return { datos, resumen, clave: crypto.randomUUID() };
}

export async function decidirPago(org: string, revision: RevisionPago, aprobar: boolean) {
  const { clave, versionMcp, resumen } = revision;
  if ((!aprobar || resumen.accion === "anticipo_proveedor") && !versionMcp) throw new ErrorHistorico("No hay una propuesta pendiente.");
  const r = versionMcp
    ? await decidirAG06(clave, versionMcp, aprobar)
    : await solicitar(org, revision.datos, revision);
  if (!aprobar) {
    z.object({ estado: z.literal("rechazada") }).parse(r);
    return null;
  }
  if (resumen.accion === "anticipo_proveedor") {
    const aplicado = comprobarAplicacion(resumen, r);
    if (!aplicado) throw new ErrorHistorico("El acuse no corresponde al anticipo. Consulta la propuesta antes de continuar.");
    return aplicado;
  }
  const confirmado = acuse.parse(r);
  if (confirmado.linea !== resumen.linea || confirmado.factura !== resumen.factura ||
    confirmado.importe !== resumen.importe || confirmado.remanenteBanco !== resumen.remanenteBanco) {
    throw new ErrorHistorico("El acuse no coincide. Comprueba el historial antes de registrar otro pago.");
  }
  return confirmado;
}
