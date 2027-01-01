/** Lectura directa del SAT para un REP ya cotejado con su XML, sin reconciliar datos. */
import { decodeXmlEntities } from "./cfdiParser.ts";
import { normalizarRfc, SAT_ENDPOINT } from "./satConsulta.ts";
import { buildSoapEnvelope, variantesAIntentar } from "./satExpresion.ts";

const cancelabilidad = ["Cancelable sin aceptación", "Cancelable con aceptación", "No cancelable"] as const;
const solicitudes = [
  "En proceso", "Solicitud rechazada", "Cancelado con aceptación", "Cancelado sin aceptación",
  "Cancelado por plazo vencido", "Plazo vencido",
] as const;

export type VigenciaRep = {
  original: string;
  fuente: "SAT";
  estado: "Vigente" | "Cancelado" | "No encontrado" | "No verificable" | "Pruebas";
  cancelabilidad: typeof cancelabilidad[number] | null;
  estatusCancelacion: string | null;
  consultadoEl: string | null;
};

// Un estado incierto puede consultarse de nuevo. No habilita una instrucción fiscal por MCP.
export function originalCancelable(sat: VigenciaRep) {
  return sat.estado === "Vigente" && !!sat.consultadoEl && !sat.estatusCancelacion &&
    (sat.cancelabilidad === "Cancelable con aceptación" || sat.cancelabilidad === "Cancelable sin aceptación");
}

// Este estado por sí solo no acredita una relación 04 ni autoriza una cancelación.
export function noCancelableSinTramite(sat: VigenciaRep, original: string) {
  return sat.estado === "Vigente" && sat.original.toUpperCase() === original.toUpperCase() &&
    !!sat.consultadoEl && sat.cancelabilidad === "No cancelable" && sat.estatusCancelacion === null;
}

export function vigenciaNoVerificable(original: string): VigenciaRep {
  return { original, fuente: "SAT", estado: "No verificable", cancelabilidad: null,
    estatusCancelacion: null, consultadoEl: null };
}

// El contrato SOAP de ConsultaResult es una secuencia plana. Se rechazan
// respuestas parciales, etiquetas duplicadas, fallos SOAP y contenido anidado.
function camposConsulta(xml: string) {
  let contenido = xml.trim().replace(/^<\?xml\s[^<>]*\?>\s*/, "");
  for (const tag of ["Envelope", "Body", "ConsultaResponse", "ConsultaResult"]) {
    const nodo = new RegExp("^<((?:[\\w.-]+:)?" + tag + ")(?:\\s[^<>]*)?>([\\s\\S]*)</\\1\\s*>$").exec(contenido);
    if (!nodo) throw new Error("sat_sobre");
    contenido = nodo[2].trim();
    if (tag === "Envelope") contenido = contenido.replace(/^<(?:[\w.-]+:)?Header\s*\/>\s*/, "");
  }
  const valores = new Map<string, string>();
  const campo = /<((?:[\w.-]+:)?(\w+))\s*(?:(?:[\w.-]+:nil=["']true["']\s*)?\/>|>([^<]*)<\/\1\s*>)/g;
  const resto = contenido.replace(campo, (_, _nombre, clave: string, valor?: string) => {
    if (valores.has(clave)) throw new Error("sat_duplicado");
    valores.set(clave, decodeXmlEntities(valor ?? "").trim().replace(/\s+/g, " "));
    return "";
  });
  if (resto.trim()) throw new Error("sat_respuesta");
  return (nombre: string) => valores.get(nombre) ?? "";
}

function opcion<T extends string>(valor: string, conocidas: readonly T[]): T | null {
  const normalizar = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  return conocidas.find(s => normalizar(s) === normalizar(valor)) ?? null;
}

async function leerSobre(res: Response) {
  if (!res.ok || !res.body) {
    await res.body?.cancel();
    throw new Error("sat_http");
  }
  const texto = new TextDecoder("utf-8", { fatal: true });
  let xml = "", bytes = 0;
  for await (const trozo of res.body) {
    bytes += trozo.byteLength;
    if (bytes > 32_768) throw new Error("sat_tamano");
    xml += texto.decode(trozo, { stream: true });
  }
  return xml + texto.decode();
}

function interpretar(xml: string, original: string): VigenciaRep | "expresion_invalida" {
  const leer = camposConsulta(xml);
  const codigo = leer("CodigoEstatus");
  const estado = leer("Estado");
  const base = vigenciaNoVerificable(original);
  const consultadoEl = new Date().toISOString();
  if (/^N\s*-?\s*601\b/i.test(codigo)) return "expresion_invalida";
  if (/^N\s*-?\s*602\b/i.test(codigo) && (!estado || /^no encontrado$/i.test(estado))) {
    return { ...base, estado: "No encontrado", consultadoEl };
  }
  if (!/^S\s*-?\s*Comprobante obtenido satisfactoriamente\.?$/i.test(codigo)) return base;
  const permite = opcion(leer("EsCancelable"), cancelabilidad);
  const solicitud = opcion(leer("EstatusCancelacion"), solicitudes);
  if (estado === "Cancelado") {
    return { ...base, estado, consultadoEl, estatusCancelacion: solicitud,
      cancelabilidad: permite === "No cancelable" ? permite : null };
  }
  if (estado !== "Vigente" || (leer("EsCancelable") && !permite) || (leer("EstatusCancelacion") && !solicitud) ||
    (solicitud && solicitud !== "En proceso" && solicitud !== "Solicitud rechazada")) return base;
  return { ...base, estado, consultadoEl, cancelabilidad: permite, estatusCancelacion: solicitud };
}

const rfc = /^[A-ZÑ&]{3,4}\d{6}[A-Z\d]{3}$/;
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

export async function consultarVigenciaRep({ original, emisor, receptor, ambiente }: {
  original: string; emisor: string; receptor: string; ambiente: string;
}): Promise<VigenciaRep> {
  // El Total fiscal del REP es cero, independientemente del monto de sus pagos.
  return consultarVigenciaCfdi({ original, emisor, receptor, ambiente, total: 0 });
}

export async function consultarVigenciaCfdi({ original, emisor, receptor, ambiente, total }: {
  original: string; emisor: string; receptor: string; ambiente: string; total: number;
}): Promise<VigenciaRep> {
  const base = vigenciaNoVerificable(original);
  if (!Number.isFinite(total) || total < 0) return base;
  if (ambiente === "sandbox") return { ...base, estado: "Pruebas" };
  const rfcEmisor = normalizarRfc(emisor), rfcReceptor = normalizarRfc(receptor);
  if (ambiente !== "live" || !uuid.test(original) || /^0{8}-(?:0{4}-){3}0{12}$/.test(original) ||
    !rfc.test(rfcEmisor) || !rfc.test(rfcReceptor)) return base;
  const datos = { uuid: original.toUpperCase(), rfcEmisor, rfcReceptor, total };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6_000);
  try {
    for (const variante of variantesAIntentar(rfcEmisor, rfcReceptor)) {
      const res = await fetch(SAT_ENDPOINT, {
        method: "POST", redirect: "error", signal: ctrl.signal,
        headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: "http://tempuri.org/IConsultaCFDIService/Consulta" },
        body: buildSoapEnvelope(datos, variante),
      });
      const resultado = interpretar(await leerSobre(res), original);
      if (resultado !== "expresion_invalida") return resultado;
    }
  } catch {
    // La indisponibilidad del SAT no debe filtrar ni la consulta ni la respuesta.
    return base;
  } finally {
    clearTimeout(timer);
  }
  return base;
}
