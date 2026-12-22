import { z } from "zod";
import { clienteConciliacion } from "@/services/conciliacion2027";
import { toDbJson } from "@/lib/supabase/cast";
import { bandeja } from "../domain/evidencia";
import type { MovimientoParseado } from "../domain/import/bbva";
async function operar(cuenta: string, accion: string, datos: object) {
  const { data, error } = await clienteConciliacion().rpc("banco_operar", {
    p_cuenta: cuenta,
    p_accion: accion,
    p_datos: toDbJson(datos),
  });
  if (error) throw new Error(error.message);
  return data;
}
async function leerOriginal(file: File) {
  if (!file.size || file.size > 8 * 1024 * 1024 || !/\.(xlsx|csv)$/i.test(file.name)) {
    throw new Error("Selecciona un CSV o XLSX de hasta 8 MB.");
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("No se pudo leer el original."));
    reader.readAsDataURL(file);
  });
}

export async function descargarOriginal(cuenta: string, linea: string, archivo: string) {
  const base64 = z.string().parse(await operar(cuenta, "original", { linea }));
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const link = document.createElement("a");
  link.download = archivo;
  link.href = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export async function recibir(cuenta: string, moneda: string, file: File | undefined, filas: MovimientoParseado[]) {
  if (!file) throw new Error("Selecciona otra vez el estado bancario.");
  const archivo = file.name;
  const original = await leerOriginal(file);
  const fechas = filas.map((f) => f.fecha).sort();
  return z
    .object({ nuevas: z.number(), repetidas: z.number() })
    .parse(await operar(cuenta, "recibir", { archivo, original, moneda, filas, inicio: fechas[0], fin: fechas.at(-1) }));
}
export async function revisar(cuenta: string, mes: string) {
  const inicio = mes + "-01",
    fin = new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5), 0)).toISOString().slice(0, 10);
  return bandeja.parse(await operar(cuenta, "revisar", { inicio, fin }));
}
export async function guardar(cuenta: string, accion: "confirmar" | "revertir" | "clasificar", datos: object) {
  return z
    .object({ ok: z.literal(true) })
    .parse(await operar(cuenta, accion, { solicitud: crypto.randomUUID(), ...datos }));
}
