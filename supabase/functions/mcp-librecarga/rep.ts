import { z } from "npm:zod@4.6.7";
import { prepararSustitucion, revisionSustitucion } from "../_shared/documentoSustituto.ts";
import { aplicaFiscal, calcularFiscalRep, diferenciaRep, mensajeFiscalRep, publicarVistaRep } from "../_shared/fuenteFiscalRep.ts";
import { correspondeAcuseRep } from "../_shared/acuseSustitucionRep.ts";
import { ConflictoFechasRep, diagnosticoRep, diagnosticoSeguimiento } from "../_shared/diagnosticoRep.ts";
import { consultarVigenciaRep } from "../_shared/vigenciaRep.ts";
import { vigenciaParaVista } from "./vigenciaParaVista.ts";
import { paridadPuente } from "./paridad.ts";
import type { Invoke } from "./handler.ts";
import { falloCuota } from "./cuota.ts";

// Algunas empresas históricas usan identificadores PostgreSQL sin bits de versión RFC.
// Sólo provienen de la RPC privada. Las entradas MCP siguen exigiendo UUID de cuenta y REP.
const organizacion = z.guid().refine(v => v !== "00000000-0000-0000-0000-000000000000");
const id = z.uuid().transform((v) => v.toLowerCase());
export const baseRep = { cuenta: id, original: id.describe("UUID del REP original, incluso después del canje.") };
const base = baseRep;
const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const herramientasRep = [
  {
    name: "lc_previsualizar_sustitucion_rep",
    description: "Coteja el REP y su cobro. Consulta en el SAT la vigencia y cancelabilidad del original sin sincronizar ni emitir. En pagos USD de facturas USD compara tipo de cambio, IVA y totales con la factura y el DOF. Prepara una propuesta sólo si puedePreparar es verdadero. Revisa vigenciaSat y avisoSat antes de autorizar.",
    action: "consultar",
    view: "rep_previa",
    schema: z.strictObject(base),
  },
  {
    name: "lc_preparar_sustitucion_rep",
    description: "Propone una sola sustitución por diferencias de importe, conversión o impuestos sobre el mismo cobro conciliado. Entrega el enlace al revisor. Usa el enlace de LibreCarga o, con permiso fiscal MCP, pide dos confirmaciones independientes para timbrar y cancelar.",
    action: "preparar",
    proposalAction: "proponer_rep",
    schema: z.strictObject({ ...base, clave: id.describe("UUID de intento. Reutiliza la clave al reintentar."),
      revision: digest.describe("Copia la revisión de lc_previsualizar_sustitucion_rep sin modificarla.") }),
  },
  {
    name: "lc_consultar_sustitucion_rep",
    description: "Consulta el estado local del REP, ambos UUID, acuse y conciliación. En divisas, paridadPuente distingue las tasas del cobro y del REP con su origen y avisos, incluso sin envío. Incluye solicitud para rastrear una propuesta propia. Con permiso fiscal usa lc_actualizar_sustitucion_rep para recuperar el timbre o el acuse sin repetir solicitudes.",
    action: "consultar",
    view: "rep_estado",
    schema: z.strictObject({ ...base, solicitud: id.optional() }),
  },
] as const;

// Los únicos datos que pueden salir del RPC privado son los campos expresos de la vista y el seguimiento.
const fuente = z.object({
  emisor: z.string().min(1), versionBanco: digest, conciliado: z.boolean(), movimiento: z.uuid().nullable(), abono: z.number().nullable(),
  pago: z.object({
    id: z.uuid(), organization_id: organizacion, factura_id: z.uuid(), updated_at: z.string(),
    uuid_rep: z.uuid(), facturapi_rep_id: z.string(), rep_xml_backup_path: z.string(), fecha_pago: z.iso.date(),
    forma_pago: z.string(), moneda: z.string(), monto: z.number().positive(), monto_aplicado_factura: z.number().positive(),
    tipo_cambio: z.number().nullable().transform(v => v ?? 0), ambiente: z.enum(["live", "sandbox"]),
  }),
  factura: z.object({ uuid_fiscal: z.uuid(), moneda: z.string(), rfc_cliente: z.string(), cliente_id: z.uuid() }),
});

const estado = z.object({
  pago: z.uuid(), documento: z.uuid(), original: z.uuid(), sustituto: z.uuid().nullable(), repActual: z.uuid().nullable(),
  estadoRep: z.string().nullable(), fase: z.enum(["sin_intento","emitiendo","sin_timbre","emitido","cancelando","rechazada","finalizada"]),
  timbrado: z.string().nullable(), solicitado: z.string().nullable(), cerrado: z.string().nullable(),
  acuseArchivado: z.boolean(), xmlArchivado: z.boolean(), recibido: z.number(), moneda: z.string(),
  paridadPuente,
  conciliado: z.boolean(), movimiento: z.uuid().nullable(), abono: z.number().nullable(),
  solicitud: z.uuid().nullable(), vence: z.string().nullable(),
  estadoPropuesta: z.enum(["utilizada","vencida","pendiente","desactualizada"]).nullable(),
});

type Datos = Record<string, unknown>;
type Descargar = (ruta: string) => Promise<Blob | null>;
const fallo = (error = "MCP_REP_ORIGEN") => ({ data: null, error });

function revisarAntesDePreparar(conciliado: boolean, diferencia: boolean) {
  if (!conciliado) return { bloqueo: "MCP_REP_BANCO", diagnostico: diagnosticoRep("REP_BANCO"),
    siguientePaso: "Vincular el abono al cobro existente en Tesorería" };
  if (!diferencia) return { bloqueo: "MCP_REP_COINCIDE", diagnostico: diagnosticoRep("REP_COINCIDE"),
    siguientePaso: mensajeFiscalRep("REP_COINCIDE") };
  return {};
}

export async function revisionDeVista(revision: string, versionBanco: string) {
  const bytes = new TextEncoder().encode(revision + ":" + versionBanco);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
}

async function resumen(datos: Datos, raw: unknown, descargar: Descargar, consultar?: typeof consultarVigenciaRep) {
  const { pago, factura, emisor, versionBanco, movimiento, abono, conciliado } = fuente.parse(raw);
  const ruta = pago.rep_xml_backup_path;
  const v2 = aplicaFiscal(pago, factura);
  if (pago.uuid_rep.toLowerCase() !== datos.original || (!conciliado && !v2) ||
    (conciliado && (!movimiento || abono !== pago.monto)) ||
    ruta.toLowerCase() !== pago.organization_id + "/rep/" + datos.original + ".xml") throw new Error("origen");
  let propuesta: ReturnType<typeof prepararSustitucion>, revision: string, fiscal;
  if (v2) {
    ({ propuesta, revision, fiscal } = await calcularFiscalRep(pago, factura, emisor, raw, { descargar }));
  } else {
    const archivo = await descargar(ruta);
    if (!archivo || archivo.size > 2_000_000) throw new Error("xml");
    propuesta = prepararSustitucion(pago, factura, await archivo.text(), emisor);
    revision = await revisionSustitucion(pago, emisor, propuesta);
  }
  const claveVista = await revisionDeVista(revision, versionBanco);
  const { anterior, recibido } = propuesta.vista;
  const diferencia = diferenciaRep(propuesta.vista);
  const vista = { ...publicarVistaRep(propuesta.vista), movimiento, abono, conciliado, pago: pago.id, documento: pago.factura_id,
    diferenciaRepMenosCobro: (Math.round(anterior * 100) - Math.round(recibido * 100)) / 100,
    revision: claveVista, puedePreparar: conciliado && diferencia,
    ...revisarAntesDePreparar(conciliado, diferencia),
    ...(consultar ? await vigenciaParaVista(propuesta, consultar) : {}),
    relacion: "04", motivo: "01" };
  return { vista, revision, versionBanco, actualizado: pago.updated_at, fiscal };
}

async function comprobarAcuse(org: unknown, r: z.infer<typeof estado>, descargar: Descargar) {
  const scope = organizacion.safeParse(org);
  if (!scope.success || !r.acuseArchivado || !r.sustituto || r.fase !== "finalizada") return null;
  const archivo = await descargar(scope.data + "/rep/" + r.original.toUpperCase() + "-acuse.xml");
  if (!archivo || archivo.size > 2_000_000) return null;
  if (!correspondeAcuseRep(await archivo.text(), r.original)) return null;
  const bytes = await crypto.subtle.digest("SHA-256", await archivo.arrayBuffer());
  return { original: r.original, sustituto: r.sustituto, cerrado: r.cerrado,
    sha256: Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("") };
}

function siguientePaso(r: z.infer<typeof estado>, completo: boolean) {
  switch (r.fase) {
    case "emitiendo": return "Usa lc_actualizar_sustitucion_rep si está habilitada o Actualizar estado en LibreCarga. No vuelvas a timbrar.";
    case "emitido": return "Revisa los dos UUID y pide una segunda autorización para cancelar el original. Usa lc_cancelar_original_rep si está habilitada o el enlace de LibreCarga.";
    case "cancelando": return "La revisión es automática cada 30 minutos. Espera el acuse o actualiza el estado sin repetir la solicitud.";
    case "rechazada": return "Entregar ambos UUID a Contabilidad. No emitir otro REP.";
    case "finalizada": return completo ? "Cotejar el expediente contable con ambos UUID." : "Revisar el REP vigente, los respaldos y el banco con Contabilidad.";
    case "sin_timbre": return "Confirmar el rechazo sin emisión antes de volver a revisar el cobro.";
    default: return !r.conciliado ? "Validar la cuenta y el abono del cobro en Tesorería." :
      r.estadoPropuesta === "pendiente" ? "Revisa la propuesta y pide autorización para timbrar. Usa lc_timbrar_sustituto_rep si está habilitada o abre el enlace en LibreCarga." : "Obtener una vista previa nueva.";
  }
}

function canjeCompleto(r: z.infer<typeof estado>) {
  return r.xmlArchivado && r.conciliado && r.estadoRep === "Timbrado" &&
    !!r.sustituto && r.sustituto.toUpperCase() === r.repActual?.toUpperCase();
}

async function seguimiento(resp: Awaited<ReturnType<Invoke>>, datos: Datos, descargar: Descargar) {
  const error = errorOrigen(resp);
  if (error) return error;
  const r = estado.parse(resp.data);
  if (r.original.toLowerCase() !== datos.original || (datos.solicitud && datos.solicitud !== r.solicitud)) return fallo();
  const acuse = await comprobarAcuse(resp.data?.orgAcuse, r, descargar).catch(() => null);
  const completo = !!acuse && canjeCompleto(r);
  return { data: { ...r, acuse, fuenteRep: "Registro local · sin fecha de verificación", verificadoRepEl: null,
    diagnostico: diagnosticoSeguimiento(r.fase, r.conciliado),
    requiereRevisionHumana: (!completo && r.fase !== "cancelando") ||
      r.paridadPuente?.estado === "discrepancia" || r.paridadPuente?.estado === "falta_soporte",
    siguientePaso: siguientePaso(r, !!completo) } };
}

function validarRevision(vista: Awaited<ReturnType<typeof resumen>>["vista"], datos: Datos) {
  if (!vista.conciliado) return "MCP_REP_BANCO";
  if (!vista.puedePreparar) return "MCP_REP_COINCIDE";
  if (vista.revision !== datos.revision) return "MCP_REP_VERSION";
}

function errorOrigen(resp: Awaited<ReturnType<Invoke>>) {
  if (resp.error || resp.data?.error) {
    return { ...fallo(resp.error ?? String(resp.data?.error)), ...falloCuota(resp) };
  }
}

async function proponerRep(invoke: Invoke, hash: string, datos: Datos, descargar: Descargar,
  { vista, revision, versionBanco, actualizado, fiscal }: Awaited<ReturnType<typeof resumen>>) {
  const bloqueo = validarRevision(vista, datos);
  if (bloqueo) return fallo(bloqueo);
  const r = await invoke(hash, "preparar", { ...datos, pago: vista.pago, revision, versionBanco, actualizado,
    ...(fiscal ? { fiscal } : {}) });
  const salida = await seguimiento(r, datos, descargar);
  return salida.data ? { data: { ...salida.data, revision: vista.revision } } : salida;
}

// Tanto las claves como OAuth pasan por el mismo control de acceso, cuota y empresa en cada RPC.
// Esta ruta no importa el SDK de emisión ni acepta payloads, rutas o importes del cliente.
export function conRep(invoke: Invoke, descargar: Descargar, consultar = consultarVigenciaRep): Invoke {
  return async (hash, accion, datos) => {
    const preparar = accion === "preparar" && datos.accion === "proponer_rep";
    try {
      if (accion === "consultar" && datos.vista === "rep_estado") {
        return await seguimiento(await invoke(hash, accion, datos), datos, descargar);
      }
      if (datos.vista === "rep_fuente") return fallo();
      if (!preparar && datos.vista !== "rep_previa") return invoke(hash, accion, datos);
      if (!preparar && accion !== "consultar") return fallo();
      const origen = await invoke(hash, "consultar", { cuenta: datos.cuenta, original: datos.original, vista: "rep_fuente", v2: true });
      const error = errorOrigen(origen);
      if (error) return error;
      const resultado = await resumen(datos, origen.data, descargar, preparar ? undefined : consultar).catch((e: unknown) => {
        if (!preparar && e instanceof ConflictoFechasRep) {
          const { pago } = fuente.parse(origen.data);
          return { conflicto: e, documento: pago.factura_id, pago: pago.id };
        }
        throw e;
      });
      if ("conflicto" in resultado) return { ...fallo("MCP_REP_FECHA_FACTURA"), diagnosticoFiscal: resultado };
      if (!preparar) return { data: resultado.vista };
      return await proponerRep(invoke, hash, datos, descargar, resultado);
    } catch (error) {
      const codigo = error instanceof Error ? error.message : "";
      return fallo(mensajeFiscalRep(codigo) ? "MCP_" + codigo : undefined);
    }
  };
}

export function enlacesRep(data: Datos, baseUrl: string) {
  const url = new URL("/facturacion/" + data.documento, baseUrl);
  url.searchParams.set("tab", "cobros");
  url.hash = "cobro-" + data.pago;
  const cobro = url.href;
  if (!data.solicitud || !["pendiente", "utilizada"].includes(String(data.estadoPropuesta)) ||
    data.fase === "finalizada" || (data.fase === "sin_timbre" && data.estadoPropuesta !== "pendiente")) return { ...data, cobro };
  url.searchParams.set("mcpRep", String(data.solicitud));
  url.searchParams.set("pago", String(data.pago));
  url.searchParams.set("original", String(data.original));
  return { ...data, cobro, enlaceRevision: url.href };
}
