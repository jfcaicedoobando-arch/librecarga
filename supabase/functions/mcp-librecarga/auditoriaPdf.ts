import { getDocument } from "npm:unpdf@3.1.0/pdfjs";
import { z } from "npm:zod@4.6.7";
import type { Invoke } from "./handler.ts";

const maxBytes = 8 * 1024 * 1024;
const maxPaginas = 12;
const campo = z.enum(["bl", "orden", "contenedor"]);
const resultado = z.object({
  documento: z.uuid(),
  estado: z.enum(["extraido", "sin_identificadores", "no_disponible", "limite"]),
  coincidencias: z.array(z.object({
    pagina: z.int().min(1).max(maxPaginas),
    campo,
    valor: z.string().regex(/^[A-Z0-9/-]{5,35}$/),
  })).max(60),
});
type Coincidencia = z.infer<typeof resultado>["coincidencias"][number];
const adjunto = z.object({
  id: z.uuid(),
  path: z.string().regex(/^embarques\/[a-f0-9-]{36}\/[a-f0-9-]{36}\/[a-f0-9]{12}-[^/\\]+\.pdf$/),
  tamano: z.union([z.int(), z.string().regex(/^\d+$/).transform(Number)]).refine(n => n > 0 && n <= maxBytes),
});

export function identificadoresTransporte(texto: string, pagina: number): Coincidencia[] {
  const reglas: Array<[z.infer<typeof campo>, RegExp]> = [
    ["bl", /\bB\s*\/\s*L\s*(?:NO\.?|NUMBER)\s*[:#]?\s*([A-Z0-9/-]{5,35})\b/g],
    ["orden", /\b(?:S\s*\/\s*O\s*(?:NO\.?|NUMBER)|BOOKING\s*(?:NO\.?|NUMBER))\s*[:#]?\s*([A-Z0-9/-]{5,35})\b/g],
    ["contenedor", /\b([A-Z]{4}\s*\d{7})\b/g],
  ];
  return reglas.flatMap(([campo, regla]) => {
    const valores = new Set([...texto.toUpperCase().matchAll(regla)].map(m => m[1].replaceAll(/\s+/g, "")));
    return [...valores].filter(valor => /\d/.test(valor)).map(valor => ({ campo, valor, pagina }));
  });
}

async function extraerPdf(blob: Blob, documento: string) {
  const coincidencias: Coincidencia[] = [];
  if (blob.size > maxBytes) return { documento, estado: "limite", coincidencias };
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const tarea = getDocument({ data: bytes, stopAtErrors: true, useSystemFonts: false, disableFontFace: true, verbosity: 0 });
  try {
    const pdf = await tarea.promise;
    if (pdf.numPages > maxPaginas) return { documento, estado: "limite", coincidencias };
    let caracteres = 0;
    for (let numero = 1; numero <= pdf.numPages; numero++) {
      const pagina = await pdf.getPage(numero);
      const { items } = await pagina.getTextContent();
      const texto = items.flatMap(item => "str" in item ? item.str : []).join(" ");
      pagina.cleanup();
      caracteres += texto.length;
      if (caracteres > 120_000) return { documento, estado: "limite", coincidencias: [] };
      coincidencias.push(...identificadoresTransporte(texto, numero));
      if (coincidencias.length > 60) return { documento, estado: "limite", coincidencias: [] };
    }
    return { documento, estado: coincidencias.length ? "extraido" : "sin_identificadores", coincidencias };
  } finally {
    await tarea.destroy().catch(() => undefined);
  }
}

export const extraccionPdf = resultado;

export function conAuditoriaPdf(invoke: Invoke, descargar: (path: string) => Promise<Blob | null>): Invoke {
  return async (digest, accion, datos) => {
    const respuesta = await invoke(digest, accion, datos);
    if (!respuesta.data || respuesta.error || accion !== "lectura" || datos.nombre !== "lc_revisar_documentos_embarque") {
      return respuesta;
    }
    const { archivoInterno, ...data } = respuesta.data;
    if (archivoInterno == null) return { ...respuesta, data };
    const autorizado = adjunto.safeParse(archivoInterno);
    const filtros = z.object({ embarque: z.uuid(), documento: z.uuid() }).safeParse(datos.filtros);
    if (!autorizado.success || !filtros.success || autorizado.data.id !== filtros.data.documento ||
      !autorizado.data.path.startsWith(`embarques/${filtros.data.embarque}/${filtros.data.documento}/`)) {
      return { data: null, error: "MCP_DATOS" };
    }
    const { id, path, tamano } = autorizado.data;
    try {
      const blob = await descargar(path);
      if (blob && blob.size === tamano) return { data: { ...data, extraccion: await extraerPdf(blob, id) } };
    } catch { /* El resto del cotejo sigue disponible sin exponer rutas o errores del PDF. */ }
    return { data: { ...data, extraccion: { documento: id, estado: "no_disponible", coincidencias: [] } } };
  };
}
