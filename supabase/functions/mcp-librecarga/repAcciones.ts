import { z } from "npm:zod@4.6.7";
import { baseRep, revisionDeVista } from "./rep.ts";
import type { Invoke } from "./handler.ts";
import { falloCuota } from "./cuota.ts";
import { noCancelableSinTramite, originalCancelable, type VigenciaRep } from "../_shared/vigenciaRep.ts";

const propia = { ...baseRep, solicitud: z.uuid().toLowerCase().describe("Solicitud propia de lc_preparar_sustitucion_rep. Consérvala para todo el trámite.") };
const revision = z.string().regex(/^[a-f0-9]{64}$/).describe("Revisión exacta de la propuesta que revisó la persona.");
const timbrar = z.strictObject({ ...propia, revision, autorizacion: z.literal("TIMBRAR SUSTITUTO") });
const cancelar = z.strictObject({ ...propia, revision, sustituto: z.uuid().toLowerCase(), autorizacion: z.literal("CANCELAR ORIGINAL") });
const clavesPropias = z.strictObject(propia);
const actualizar = z.strictObject({ ...propia, solicitud: propia.solicitud.optional().describe(
  "Si se perdió la respuesta, omite solicitud sólo para recuperar una propuesta propia inequívoca por cuenta y UUID original.",
) });

export const accionesRep = [
  {
    name: "lc_timbrar_sustituto_rep", action: "fiscal", paso: "timbrar", schema: timbrar,
    description: "Emite un REP sustituto relacionado 04. Muestra UUID original, cobro, fecha, tasa, IVA y total. Requiere autorización expresa de la persona para este timbrado. No cancela. Si se pierde la respuesta usa lc_actualizar_sustitucion_rep.",
  },
  {
    name: "lc_cancelar_original_rep", action: "fiscal", paso: "cancelar", schema: cancelar,
    description: "Solicita la cancelación del original con motivo 01, ligada sólo al sustituto verificado. Muestra ambos UUID y pide una segunda autorización expresa después del timbrado. Nunca repitas la solicitud. Sigue con lc_actualizar_sustitucion_rep.",
  },
  {
    name: "lc_actualizar_sustitucion_rep", action: "fiscal", paso: "consultar", schema: actualizar,
    description: "Recupera el resultado de la solicitud propia, consulta al proveedor y al SAT y guarda XML o acuse si corresponde. Puede finalizar el canje del mismo cobro. Nunca timbra ni solicita cancelación.",
  },
] as const;

const uuid = z.uuid().toLowerCase();
const contexto = z.object({
  habilitado: z.literal(true), actor: uuid, org: z.guid(), cuenta: uuid, pago: uuid, original: uuid,
  ambiente: z.enum(["live", "sandbox"]), revision, versionBanco: revision,
  folioOriginal: z.string().nullish(), folioSustituto: z.string().nullish(),
});
type Contexto = z.infer<typeof contexto>;
type Paso = typeof accionesRep[number]["paso"];
type Datos = Record<string, unknown>;
type Claves = z.infer<typeof clavesPropias>;
export type OperacionRep = {
  paso: Paso; solicitud: string; sustituto?: string;
  contexto: Contexto;
};
export type CanalRep = {
  archivos?: import("./repDocumentos.ts").ArchivosRep;
  agrupado?: import("./repAgrupado.ts").CanalAgrupado;
  contexto: (digest: string, solicitud?: string, buscar?: Pick<Claves, "cuenta" | "original">) => Promise<unknown>;
  ejecutar: (op: OperacionRep) => Promise<Resultado>;
};
type Resultado = {
  error?: string;
  vigenciaSat?: VigenciaRep;
  cancelacionPorSustitucion?: boolean;
  pendiente?: string;
  comparacion?: Datos;
};

export async function habilitadoRep(canal: CanalRep, digest: string) {
  try {
    return z.object({ habilitado: z.literal(true) }).safeParse(await canal.contexto(digest)).success;
  } catch {
    return false;
  }
}

const fallo = (error = "MCP_REP_VERSION") => ({ data: null, error });
const misma = (valor: unknown, uuid: string) => typeof valor === "string" && valor.toLowerCase() === uuid;

function listoParaMotivo01(e: Datos, sat: VigenciaRep) {
  return etapa("cancelar", e) && !!e.sustituto && !e.solicitado && typeof e.original === "string" &&
    noCancelableSinTramite(sat, e.original);
}

function orientar(e: Datos, { vigenciaSat: sat, pendiente, comparacion, cancelacionPorSustitucion }: Resultado) {
  const salida = { ...e, ...(sat && { vigenciaSat: sat }), ...(comparacion && { comparacion }) };
  if (e.fase === "emitiendo" && pendiente) return { ...salida, pendiente };
  if (!sat || sat.estado === "Pruebas") return salida;
  const detener = (siguientePaso: string) => ({ ...salida, requiereRevisionHumana: true, siguientePaso });
  if (e.fase === "cancelando") {
    if (sat.estado === "No encontrado" || ["Solicitud rechazada", "Plazo vencido"].includes(sat.estatusCancelacion ?? "")) {
      return detener("Revisa los dos UUID y la respuesta del SAT con Contabilidad. No repitas la solicitud.");
    }
    if (sat.estado === "Cancelado") return { ...salida, siguientePaso:
      "El SAT registra el original cancelado. Falta verificar y guardar el acuse. Seguimiento automático cada 30 minutos." };
  }
  if (cancelacionPorSustitucion && listoParaMotivo01(e, sat)) {
    return { ...salida, cancelacionPorSustitucion: true, requiereRevisionHumana: true,
      siguientePaso: "El SAT puede indicar «No cancelable» al vincular el sustituto. Muestra ambos UUID y pide la segunda autorización para cancelar el original con motivo 01 mediante lc_cancelar_original_rep." };
  }
  if (["sin_intento", "emitido"].includes(String(e.fase)) && !originalCancelable(sat)) {
    return detener("No autorices otra operación. Verifica la situación del original con el SAT y Contabilidad.");
  }
  return salida;
}

// El estado y el expediente se vuelven a leer por el mismo acceso. Nunca se publica
// la respuesta del proveedor, el perfil interno ni una ruta de almacenamiento.
async function leer(invoke: Invoke, digest: string, claves: Claves, canal: CanalRep): Promise<
  { data?: never; error: string; retry_after?: number } | { data: Datos; contexto: Contexto }
> {
  const salida = await invoke(digest, "consultar", { ...claves, vista: "rep_estado" });
  const cuota = falloCuota(salida);
  if (cuota) return cuota;
  if (salida.error || !salida.data) return { error: salida.error ?? "MCP_REP_ORIGEN" };
  const ctx = contexto.safeParse(await canal.contexto(digest, claves.solicitud));
  if (!ctx.success) return { error: "MCP_REP_PERMISO" };
  const c = ctx.data, e = salida.data;
  if (c.cuenta !== claves.cuenta || c.original !== claves.original || !misma(e.original, c.original) ||
    !misma(e.pago, c.pago) || !misma(e.solicitud, claves.solicitud) ||
    !["pendiente", "utilizada"].includes(String(e.estadoPropuesta))) return { error: "MCP_REP_VERSION" };
  const data: Datos = { ...e, revision: await revisionDeVista(c.revision, c.versionBanco),
    folioOriginal: c.folioOriginal, folioSustituto: c.folioSustituto };
  return { contexto: c, data };
}

function etapa(paso: Paso, e: Datos) {
  if (paso === "consultar") return ["sin_intento", "emitiendo", "emitido", "cancelando"].includes(String(e.fase));
  if (paso === "timbrar") return e.estadoPropuesta === "pendiente" && ["sin_intento", "sin_timbre"].includes(String(e.fase));
  return e.estadoPropuesta === "utilizada" && e.fase === "emitido" && e.xmlArchivado === true && !!e.timbrado;
}

async function identificar(canal: CanalRep, digest: string, paso: Paso, { solicitud, cuenta, original }: Datos) {
  if (paso !== "consultar" || solicitud) return clavesPropias.parse({ solicitud, cuenta, original });
  const buscar = z.strictObject(baseRep).parse({ cuenta, original });
  const resultado = z.object({ habilitado: z.literal(true), solicitud: uuid }).safeParse(
    await canal.contexto(digest, undefined, buscar));
  return resultado.success ? { ...buscar, solicitud: resultado.data.solicitud } : null;
}

// La misma solicitud puede haber avanzado aunque se haya perdido la respuesta.
function resolverEtapa(paso: Paso, args: Datos, e: Datos) {
  if (paso !== "consultar" && args.revision !== e.revision) return fallo();
  if (paso === "cancelar" && !misma(e.sustituto, String(args.sustituto))) return fallo();
  if (!etapa(paso, e)) {
    if (paso === "consultar" || (e.estadoPropuesta === "utilizada" &&
      (paso === "timbrar" || ["cancelando", "finalizada", "rechazada"].includes(String(e.fase))))) return { data: e };
    return fallo();
  }
  if (paso !== "consultar" && (!e.conciliado || !e.movimiento || e.abono !== e.recibido)) return fallo("MCP_REP_BANCO");
  return null;
}

export async function ejecutarRep(canal: CanalRep, invoke: Invoke, digest: string, paso: Paso, args: Datos) {
  let iniciado = false;
  try {
    const claves = await identificar(canal, digest, paso, args);
    if (!claves) return fallo("MCP_REP_SOLICITUD");
    const antes = await leer(invoke, digest, claves, canal);
    if (!antes.data) return { ...fallo(antes.error), retry_after: antes.retry_after };
    const e = antes.data;
    const previa = resolverEtapa(paso, args, e);
    if (previa) return previa;
    if (!misma(e.repActual, claves.original) || e.estadoRep !== "Timbrado") return fallo();
    iniciado = true;
    const resultado = await canal.ejecutar({ paso, contexto: antes.contexto, solicitud: claves.solicitud,
      sustituto: paso === "cancelar" ? String(e.sustituto) : undefined });
    if (resultado.error) return fallo(resultado.error);
    const despues = await leer(invoke, digest, claves, canal);
    if (!despues.data) return fallo("MCP_REP_SEGUIMIENTO");
    return { data: orientar(despues.data, resultado) };
  } catch {
    return fallo(iniciado ? "MCP_REP_SEGUIMIENTO" : "MCP_REP_ORIGEN");
  }
}
