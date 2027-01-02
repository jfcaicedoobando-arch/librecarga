import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import type { MovimientoBBVA } from "../domain/conciliacionTypes";
import { centavos } from "../domain/evidencia";

export type AbonoRep = Pick<MovimientoBBVA, "id" | "organization_id" | "fecha" | "abono" | "repAgrupado" | "reintegroConciliado">;
export type SolicitudRep =
  | { paso: "consultar" }
  | { paso: "previsualizar"; xmls: string[]; horaPago?: string }
  | { paso: "timbrar"; xmls: string[]; horaPago?: string; revision: string; autorizacion: "TIMBRAR REP AGRUPADO"; sinPrevios: true };

export const horaPagoRep = z.iso.time({ precision: 0 });
const uuid = z.guid().toLowerCase();
const fecha = z.iso.date();
const rfc = z.string().regex(/^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$/);
const importe = z.number().positive();
const folio = z.string().regex(/^[\p{L}\p{N}_. /-]{1,80}$/u);
const abono = z.object({ movimiento: uuid, fecha, importe });
const resumen = abono.extend({
  moneda: z.literal("MXN"), emisor: rfc, receptor: rfc,
  facturas: z.array(z.object({
    uuid, folio: z.string().regex(/^[1-9]\d{0,8}$/), fecha, original: importe, credito: z.number().nonnegative(),
    aplicado: importe, base: importe, iva: importe, saldo: z.literal(0),
  })).min(2).max(10),
  notas: z.array(z.object({ uuid, factura: uuid, fecha, importe })).max(10),
});
const conDetalle = abono.extend({ resumen });
const respuesta = z.discriminatedUnion("estado", [
  abono.extend({ estado: z.literal("disponible") }),
  conDetalle.extend({ estado: z.literal("previsualizado"), revision: z.string().regex(/^[a-f0-9]{64}$/), horaPago: horaPagoRep.optional() }),
  conDetalle.extend({ estado: z.literal("reservado") }),
  conDetalle.extend({ estado: z.literal("emitido") }),
  conDetalle.extend({ estado: z.literal("aplicado"), rep: uuid, folio, verificado: z.iso.datetime({ offset: true }) }),
]);
export type ResultadoRep = z.infer<typeof respuesta>;
export type ResumenRep = z.infer<typeof resumen>;

function coincide(m: AbonoRep, datos: z.infer<typeof abono>) {
  return datos.movimiento === m.id && datos.fecha === m.fecha && datos.importe === m.abono;
}

function cuadra({ facturas, notas, importe }: ResumenRep) {
  const documentos = [...facturas, ...notas];
  if (documentos.length > 12 || new Set(documentos.map(d => d.uuid)).size !== documentos.length) return false;
  if (new Set(facturas.map(f => f.folio)).size !== facturas.length || new Set(notas.map(n => n.factura)).size !== notas.length) return false;
  if (notas.some(n => !facturas.some(f => f.uuid === n.factura))) return false;
  if (facturas.reduce((total, f) => total + centavos(f.aplicado), 0) !== centavos(importe)) return false;
  return facturas.every(f => {
    const credito = centavos(notas.find(n => n.factura === f.uuid)?.importe ?? 0);
    return credito === centavos(f.credito) && centavos(f.original) - credito === centavos(f.aplicado)
      && centavos(f.base) + centavos(f.iva) === centavos(f.aplicado);
  });
}

const mensajes = {
  DOCUMENTOS: "Comprueba que los XML sean originales y del mismo cliente. Incluye las notas de crédito relacionadas.",
  PERMISO: "Revisa la empresa activa y tu permiso para emitir complementos de pago.",
  CAMBIO: "Revisa que el abono esté disponible y que coincida con las facturas menos sus notas de crédito. Actualiza los movimientos.",
  CLIENTE: "Comprueba que el emisor y el cliente activo coincidan con los datos fiscales de todos los XML.",
  PROVEEDOR: "No se pudieron verificar el emisor o los antecedentes en Facturapi. Consulta de nuevo el estado del abono.",
  VIGENCIA: "No se pudo confirmar la vigencia de los CFDI. Verifícalos en el SAT.",
  REVISION: "La revisión ya no es válida. Consulta el estado antes de preparar otra vista previa.",
  PENDIENTE: "El resultado sigue pendiente. Consulta el estado de este abono sin repetir el timbrado.",
  DUPLICADO: "Ya existe una operación relacionada. Revisa el estado de este abono antes de continuar.",
  DATOS: "Comprueba el abono, los folios y los saldos pendientes del mismo cliente en MXN.",
};
const errorRep = z.object({
  error: z.enum(["DOCUMENTOS", "PERMISO", "CAMBIO", "CLIENTE", "PROVEEDOR", "VIGENCIA", "REVISION", "PENDIENTE", "DUPLICADO", "DATOS"]),
});

export class ErrorRepAgrupado extends Error {
  constructor(readonly codigo: keyof typeof mensajes) {
    super(mensajes[codigo]);
  }
}

function comprobarSolicitud(m: AbonoRep, solicitud: SolicitudRep, r: ResultadoRep) {
  if (r.estado === "disponible" && (m.repAgrupado || solicitud.paso !== "consultar")) throw new ErrorRepAgrupado("PENDIENTE");
  if (r.estado === "previsualizado" && (solicitud.paso !== "previsualizar" || r.horaPago !== solicitud.horaPago ||
    r.resumen.facturas.length + r.resumen.notas.length !== solicitud.xmls.length)) throw new ErrorRepAgrupado("PENDIENTE");
}

export async function solicitarRep(m: AbonoRep, solicitud: SolicitudRep) {
  if (m.reintegroConciliado) throw new ErrorRepAgrupado("CAMBIO");
  if (m.repAgrupado && solicitud.paso !== "consultar") throw new ErrorRepAgrupado("PENDIENTE");
  const { data, error } = await supabase.functions.invoke<unknown>("rep-agrupado", {
    body: { movimiento: m.id, ...solicitud },
    headers: { "x-organization-id": m.organization_id },
    timeout: 90_000,
  });
  // Jamás propagar el XML, el cuerpo de error del proveedor o los datos de otro abono.
  if (error?.context instanceof Response) {
    const fallo = errorRep.safeParse(await error.context.json());
    if (fallo.success) throw new ErrorRepAgrupado(fallo.data.error);
  }
  const resultado = respuesta.safeParse(data);
  if (error || !resultado.success) throw new ErrorRepAgrupado("PENDIENTE");
  const r = resultado.data;
  if (!coincide(m, r) || ("resumen" in r && (!coincide(m, r.resumen) || !cuadra(r.resumen))))
    throw new ErrorRepAgrupado("CAMBIO");
  comprobarSolicitud(m, solicitud, r);
  return r;
}
