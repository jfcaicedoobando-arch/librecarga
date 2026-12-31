import { z } from "zod";
import { clienteConciliacion } from "@/services/conciliacion2027";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { toDbJson } from "@/lib/supabase/cast";
import { centavos } from "../domain/evidencia";
import { esSoporteRep, MARCA_REP } from "../domain/soporteRep";
import { verificarRepExtracto } from "./verificarRepExtracto";

const partida = z.object({ movimiento: z.string(), importe: z.number() });
const comprobante = z.object({
  id: z.string(), retirada: z.boolean(), creado: z.string(), autor: z.string(), referencia: z.string(),
  motivo: z.string(), version: z.number(), partidas: z.array(partida),
  desglose: z.array(z.object({
    pago: z.string(), factura: z.string(), folio: z.string(), monto: z.number(), moneda: z.string(),
    uuid: z.string().nullable(), rep: z.string().nullable(), fecha: z.string().nullish(),
  })),
});
const correccion = z.object({
  antes: z.number(), despues: z.number(), ajuste: z.number(), diferencia: z.number(), moneda: z.string(),
  tratamiento: z.enum(["saldo", "nc"]), autor: z.string(), fecha: z.string(), motivo: z.string(), folio: z.string(),
});
const lectura = z.object({
  version: z.number().nullable(), vigente: z.boolean(), historial: z.array(comprobante), correcciones: z.array(correccion),
});
export type PartidaCobro = z.infer<typeof partida>;
export type Expediente = z.infer<typeof lectura>;

function clave(partidas: PartidaCobro[]) {
  return partidas.map(p => `${p.movimiento}:${centavos(p.importe)}`).sort().join("|");
}

export function coincideReparto(datos: Expediente | undefined, partidas: PartidaCobro[]) {
  const actual = datos?.historial[0];
  return !!actual && !!datos?.vigente && !actual.retirada && actual.version === datos.version && clave(actual.partidas) === clave(partidas);
}

async function operar(linea: string, accion: string, datos: object) {
  const sesion = captureAuthDataScope();
  const { data, error } = await clienteConciliacion().rpc("banco_expediente_cobro", {
    p_linea: linea, p_accion: accion, p_datos: toDbJson(datos),
  });
  sesion.assertCurrent();
  if (error) throw new Error("Comprueba permisos, PDF vigente, cobros y fecha del periodo.");
  return data;
}

export async function consultarExpediente(linea: string) {
  return lectura.parse(await operar(linea, "consultar", {}));
}

export async function descargarAviso(linea: string, id: string) {
  const base64 = z.string().parse(await operar(linea, "descargar", { id }));
  const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
  const enlace = document.createElement("a");
  enlace.download = "soporte-de-cobro.pdf";
  enlace.href = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  enlace.click();
  setTimeout(() => URL.revokeObjectURL(enlace.href), 1000);
}

interface Anexo {
  linea: string; versionLinea?: string; version: number;
  motivo: string; partidas: PartidaCobro[]; pdf: File; extracto?: string;
}

export async function guardarAviso({ linea, pdf, partidas, extracto, motivo, ...datos }: Anexo) {
  if (!pdf.size || pdf.size > 4194304 || pdf.type !== "application/pdf") throw new Error("Selecciona un PDF de hasta 4 MB.");
  const sesion = captureAuthDataScope();
  const nota = (extracto ? MARCA_REP : "") + motivo.trim();
  if (motivo.trim().length < 8 || nota.length > 500 || esSoporteRep(motivo.trim())) throw new Error("Revisa la justificación del soporte.");
  const archivo = await new Promise<string>((resolve, reject) => {
    const lector = new FileReader();
    lector.onload = () => resolve(String(lector.result).split(",")[1]);
    lector.onerror = () => reject(new Error("No se pudo leer el PDF."));
    lector.readAsDataURL(pdf);
  });
  sesion.assertCurrent();
  if (extracto) await verificarRepExtracto(extracto);
  sesion.assertCurrent();
  const valor = await operar(linea, "guardar", { ...datos, motivo: nota, archivo, partidas: z.array(partida).parse(partidas) });
  return z.object({ ok: z.literal(true) }).parse(valor);
}

const remesa = z.object({ expediente: z.literal(true), partidas: z.array(z.object({ linea: z.string() })).nonempty() });
export async function vincularReparto(datos: object) {
  const { partidas } = remesa.parse(datos);
  if (!("extracto" in datos)) return operar(partidas[0].linea, "confirmar", datos);
  const { extracto, ...solicitud } = datos;
  const sesion = captureAuthDataScope();
  await verificarRepExtracto(z.string().min(1).parse(extracto));
  sesion.assertCurrent();
  return operar(partidas[0].linea, "confirmar", solicitud);
}
