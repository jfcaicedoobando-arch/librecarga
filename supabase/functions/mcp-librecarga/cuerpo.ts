import { Buffer } from "node:buffer";
import { herramientasAgrupado } from "./repAgrupado.ts";

const LIMITE = 16_384;
// Espacio acotado para 1 MiB de XML y los escapes de comillas, barras y saltos de línea.
const LIMITE_CON_XML = LIMITE + 2 * 1_048_576;
const conXml = (name: unknown) => herramientasAgrupado.some(t => t.paso !== "consultar" && name === t.name);

export function excedeCabecera(req: Request, admiteXml: boolean) {
  const nombre = req.headers.get("Mcp-Name");
  const limite = admiteXml && (!nombre || conXml(nombre)) ? LIMITE_CON_XML : LIMITE;
  return Number(req.headers.get("Content-Length")) > limite;
}

function objeto(valor: unknown): valor is Record<string, unknown> {
  return !!valor && typeof valor === "object" && !Array.isArray(valor);
}

function esEnvioXml(mensaje: unknown) {
  if (!objeto(mensaje) || mensaje.method !== "tools/call" || !objeto(mensaje.params)) return false;
  const params = mensaje.params;
  if (!conXml(params.name) || !objeto(params.arguments)) return false;
  const args = params.arguments;
  if (!Array.isArray(args.xmls) || args.xmls.length > 12 ||
    !args.xmls.every(x => typeof x === "string")) return false;
  const resto = { ...mensaje, params: { ...params, arguments: { ...args, xmls: [] } } };
  return Buffer.byteLength(JSON.stringify(resto)) <= LIMITE;
}

// El resto del catálogo conserva su límite, incluso sin Content-Length o sin Mcp-Name.
export async function leerCuerpo(req: Request, permitirXml: () => Promise<boolean>) {
  const reader = req.body?.getReader();
  if (!reader) return null;
  let buffer = new Uint8Array(LIMITE);
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.byteLength > buffer.length) {
      if (size + value.byteLength > LIMITE_CON_XML || !await permitirXml()) {
        await reader.cancel();
        return undefined;
      }
      const ampliado = new Uint8Array(LIMITE_CON_XML);
      ampliado.set(buffer);
      buffer = ampliado;
    }
    buffer.set(value, size);
    size += value.byteLength;
  }
  const mensaje: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, size)));
  if (Math.max(size, Number(req.headers.get("Content-Length")) || 0) > LIMITE && !esEnvioXml(mensaje)) return undefined;
  return mensaje;
}
