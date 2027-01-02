import { Buffer } from "node:buffer";
import { z } from "npm:zod@4.6.7";
import { ErrorAgrupado, horaPago } from "../_shared/repAgrupado/contrato.ts";
import type { Invoke } from "./handler.ts";
import type { CanalRep } from "./repAcciones.ts";
import { falloCuota } from "./cuota.ts";

const movimiento = z.uuid().toLowerCase().describe("ID del abono histórico MXN en Tesorería.");
const revision = z.string().regex(/^[a-f0-9]{64}$/).describe("Revisión exacta del resumen autorizado.");
const documentos = z.array(z.uuid().toLowerCase()).min(2).max(12)
  .describe("IDs de los XML en cliente_documentos. Omite xmls.");
const xmls = z.array(z.string().min(100).max(262_144)).min(2).max(12)
  .describe("XML originales completos como texto UTF-8, hasta 256 KiB por archivo y 1 MiB en total. Omite documentos.");
const origen = {
  movimiento, documentos: documentos.optional(), xmls: xmls.optional(),
  horaPago: horaPago.optional().describe("Hora de abono según el CEP en el centro de México (HH:mm:ss, 24 h). Omítela sólo si la desconoces. Repite la hora de la vista previa al timbrar."),
};

function fuenteUnica(datos: { documentos?: string[]; xmls?: string[] }) {
  if (datos.documentos) return !datos.xmls && new Set(datos.documentos).size === datos.documentos.length;
  if (!datos.xmls || new Set(datos.xmls).size !== datos.xmls.length) return false;
  const bytes = datos.xmls.map(xml => Buffer.byteLength(xml, "utf8"));
  return bytes.every(n => n <= 262_144) && bytes.reduce((s, n) => s + n, 0) <= 1_048_576;
}

export const herramientasAgrupado = [
  {
    name: "lc_previsualizar_rep_agrupado", action: "rep_agrupado", paso: "previsualizar",
    description: "Revisa un abono histórico y 2 a 10 facturas PPD en MXN con IVA del 16 % y sus notas de crédito. Usa documentos o xmls. Muestra los UUID, importes y saldos antes de pedir autorización. No timbra ni aplica.",
    schema: z.strictObject(origen).refine(fuenteUnica),
  },
  {
    name: "lc_timbrar_rep_agrupado", action: "rep_agrupado", paso: "timbrar",
    description: "Timbra un único REP y aplica el abono histórico. Requiere autorización expresa para el resumen revisado. Repite los mismos documentos o XML y la revisión de la vista previa. Ante cualquier duda consulta el movimiento con lc_consultar_rep_agrupado. Nunca repitas el timbrado.",
    schema: z.strictObject({
      ...origen, revision, autorizacion: z.literal("TIMBRAR REP AGRUPADO"),
      sinPrevios: z.literal(true).describe("La persona confirmó que cotejó la transferencia con el banco y verificó al ordenante, revisó todos los REP en el SAT y el ERP anterior y descartó pagos previos, sustituciones y notas de crédito adicionales."),
    }).refine(fuenteUnica),
  },
  {
    name: "lc_consultar_rep_agrupado", action: "rep_agrupado", paso: "consultar",
    description: "Consulta el mismo movimiento y recupera el resultado del intento. Puede guardar el REP y completar la aplicación. Nunca timbra ni solicita otra emisión.",
    schema: z.strictObject({ movimiento }),
  },
] as const;

const id = z.guid().toLowerCase().refine(v => v !== "00000000-0000-0000-0000-000000000000");
const identidad = z.object({ org: id, actor: id, acceso: id });
const folioFactura = z.string().regex(/^[1-9][0-9]{0,8}$/);
const folioRep = z.string().regex(/^P[1-9][0-9]{0,15}$/);
const rfc = z.string().regex(/^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$/);
const fecha = z.iso.date();
const importe = z.number().positive();
const abono = z.object({ movimiento, fecha, importe });
const resumen = abono.extend({
  moneda: z.literal("MXN"), emisor: rfc, receptor: rfc, cliente: id,
  facturas: z.array(z.object({
    uuid: id, folio: folioFactura, fecha, original: importe, credito: z.number().nonnegative(),
    aplicado: importe, base: importe, iva: importe, saldo: z.literal(0),
  })).min(2).max(10),
  notas: z.array(z.object({ uuid: id, factura: id, importe, fecha })).max(10),
});
// Lista permitida, también en los objetos anidados. No divulgar rutas, XML ni respuestas del PAC.
const completo = abono.extend({ resumen });
const timbrado = completo.extend({ rep: id, folio: folioRep });
const recibo = z.discriminatedUnion("estado", [
  abono.extend({ estado: z.literal("disponible") }),
  completo.extend({ estado: z.literal("previsualizado"), revision, horaPago: horaPago.optional() }),
  completo.extend({ estado: z.literal("reservado") }),
  completo.extend({ estado: z.literal("emitido") }),
  timbrado.extend({ estado: z.literal("aplicado"), verificado: z.iso.datetime({ offset: true }) }),
]);
type Paso = typeof herramientasAgrupado[number]["paso"];
export interface CanalAgrupado {
  contexto(digest: string): Promise<unknown>;
  ejecutar(actor: z.infer<typeof identidad>, datos: Record<string, unknown>): Promise<unknown>;
}

const fallo = (error: string) => ({ data: null, error });

// La emisión agrupada y la sustitución de un REP son permisos distintos por conexión.
export async function habilitadoAgrupado(canal: CanalRep | undefined, digest: string) {
  try {
    return !!canal?.agrupado && identidad.safeParse(await canal.agrupado.contexto(digest)).success;
  } catch {
    return false;
  }
}

function validarRecibo(bruto: unknown, paso: Paso, entrada: Record<string, unknown>) {
  const respuesta = recibo.safeParse(bruto);
  if (!respuesta.success || respuesta.data.movimiento !== entrada.movimiento) return null;
  const r = respuesta.data;
  if ("resumen" in r && (r.resumen.movimiento !== r.movimiento || r.resumen.importe !== r.importe ||
    r.resumen.fecha !== r.fecha)) return null;
  if (r.estado === "previsualizado" && (paso !== "previsualizar" || r.horaPago !== entrada.horaPago)) return null;
  if (r.estado === "disponible" && paso !== "consultar") return null;
  return r;
}

export async function agruparRep(canal: CanalRep | undefined, invoke: Invoke, digest: string, paso: Paso, datos: Record<string, unknown>) {
  const permiso = fallo("MCP_AGRUPADO_PERMISO");
  const incierto = fallo(paso === "previsualizar" ? "MCP_AGRUPADO_DATOS" : "MCP_AGRUPADO_PENDIENTE");
  try {
    if (!canal?.agrupado) return permiso;
    // Consumir la cuota de la conexión sin reenviar XML a la consulta general de MCP.
    const cuota = await invoke(digest, "consultar", {});
    const bloqueo = cuota.error ?? cuota.data?.error;
    if (bloqueo || !cuota.data) {
      const limitado = falloCuota(cuota);
      return limitado ? { data: null, ...limitado } : permiso;
    }
    const actor = identidad.safeParse(await canal.agrupado.contexto(digest));
    if (!actor.success) return permiso;
    const bruto = await canal.agrupado.ejecutar(actor.data, { ...datos, paso });
    const data = validarRecibo(bruto, paso, datos);
    return data ? { data } : incierto;
  } catch (error) {
    return error instanceof ErrorAgrupado ? fallo("MCP_AGRUPADO_" + error.codigo) : incierto;
  }
}
