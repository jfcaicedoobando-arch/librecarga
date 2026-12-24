import { z } from "zod";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { MENSAJES_COTEJO_PDF } from "@/lib/errors/lcCodeMessages.librepaq";
import { toDbJson } from "@/lib/supabase/cast";
import { clienteConciliacion } from "@/services/conciliacion2027";
import { lecturaPdf, type LecturaPdf } from "../domain/estadoPdf";
import { evaluacionPdf, historialPdf, type DecisionPdf } from "../domain/revisionPdf";

const estado = z.object({
  id: z.uuid(),
  version: z.number().int().positive(),
  status: z.enum(["received", "review", "verified", "withdrawn"]),
  withdrawalReason: z.string().nullish(),
  deliveredVersion: z.number().int().nonnegative(),
  from: z.iso.date(),
  to: z.iso.date(),
  currency: z.enum(["MXN", "USD"]),
  support: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  lectura: lecturaPdf.nullable(),
  pagesDetected: z.number().int().positive().nullish(),
  reason: z.string().nullable().optional(),
}).refine((e) => e.deliveredVersion <= e.version);
export type EstadoPdf = z.infer<typeof estado>;

export class ErrorEstadoPdf extends Error {}
const errores: Record<string, string> = {
  LC_PDF_ARCHIVO: "Revisa que sea un PDF bancario completo y de hasta 10 MB.",
  LC_BANCO_PERMISO: "Revisa tu empresa activa y tus permisos de tesorería.",
  LC_PDF_CUENTA: "El archivo ya se guardó en otra cuenta o periodo. Revisa la selección.",
  LC_PDF_MOTIVO: "Explica el motivo del retiro en una sola línea de 8 a 300 caracteres.",
  LC_PDF_PERIODO: "Revisa el periodo y la fecha de inicio del enlace con LibrePaq.",
  LC_PDF_CERRADO: "El periodo está cerrado. Consulta con el despacho antes de corregirlo.",
  LC_PDF_VERSION: "Hay una versión más reciente. Actualiza la lista antes de continuar.",
  ...MENSAJES_COTEJO_PDF,
  LC_PDF_VINCULO: "Revisa el enlace con LibrePaq y la empresa de destino.",
  LC_PDF_LECTURA: "Verifica la cuenta, moneda, páginas, líneas y totales contra el PDF.",
  LC_PDF_DUPLICADO: "Ya hay evidencia para este periodo. Revisa los originales antes de confirmar.",
  LC_PDF_CONTINUIDAD: "El cierre de un estado y la apertura del siguiente no coinciden. Revisa ambos antes de comprobar.",
  LC_PDF_APLICADO: "La fila modificada tiene un vínculo o traspaso activo. Revisa el soporte antes de revertirlo.",
};
async function operar(cuenta: string, accion: string, datos: object) {
  const { data, error } = await clienteConciliacion().rpc("banco_estado_pdf", {
    p_cuenta: cuenta, p_accion: accion, p_datos: toDbJson(datos),
  });
  if (error) throw new ErrorEstadoPdf(errores[error.message] ?? "No se pudo recuperar el estado bancario. Actualiza y reintenta.");
  return data;
}

export async function listarEstadosPdf(cuenta: string, desde: string, hasta: string) {
  return z.array(estado).parse(await operar(cuenta, "listar", { desde, hasta }));
}
export async function retirarEstadoPdf(cuenta: string, id: string, version: number, motivo: string) {
  return estado.parse(await operar(cuenta, "retirar", { id, version, motivo }));
}
export async function descargarOriginalPdf(cuenta: string, id: string) {
  const { base64 } = z.object({ base64: z.string() }).parse(await operar(cuenta, "descargar", { id }));
  return new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: "application/pdf" });
}

export async function reenviarEstadoPdf(cuenta: string, id: string) {
  const { data, error } = await clienteConciliacion().functions.invoke("librepaq-sync", {
    body: { action: "statement", cuenta, id },
  });
  if (error) throw new ErrorEstadoPdf("Entrega pendiente. Revisa el enlace con el despacho e intenta de nuevo.");
  const acuse = estado.parse(data);
  if (acuse.id !== id) throw new ErrorEstadoPdf("El acuse corresponde a otro PDF. Actualiza la lista.");
  return acuse;
}

// El original ya se guardó. Una interrupción en el puente deja el reintento al proceso programado.
async function entregar(cuenta: string, actual: EstadoPdf) {
  if (actual.deliveredVersion >= actual.version) return actual;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      reenviarEstadoPdf(cuenta, actual.id).then((recibido) =>
        recibido.support === actual.support && recibido.version >= actual.version ? recibido : actual
      ).catch(() => actual),
      new Promise<EstadoPdf>((resolve) => { timer = setTimeout(() => resolve(actual), 2000); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
async function comprobarDestino(cuenta: string, desde: string, hasta: string) {
  const { data, error } = await clienteConciliacion().functions.invoke("librepaq-sync", {
    body: { action: "statement-check", cuenta, desde, hasta },
  });
  if (!error && data?.ready === true && data.documentOnly === true &&
    data.cuenta === cuenta && data.desde === desde && data.hasta === hasta) return;
  const motivos = new Map([
    ["account", "Revisa con el despacho el banco, la terminación y la moneda en el catálogo de LibrePaq."],
    ["upgrade", "Pide al despacho actualizar LibrePaq para recibir documentos sin generar movimientos."],
    ["locked", "El periodo está cerrado en LibrePaq. Consulta al responsable del cierre."],
    ["overlap", "Ya hay un estado o movimientos para ese periodo. Revisa la evidencia en ambos sistemas."],
  ]);
  const codigo = data?.ready === true && data.documentOnly !== true ? "upgrade" : data?.code;
  throw new ErrorEstadoPdf("PDF sin guardar. " + (motivos.get(codigo) ??
    "No se pudo confirmar el destino en LibrePaq. Revisa el enlace con el despacho y vuelve a intentar."));
}

export async function guardarOriginalPdf(cuenta: string, archivo: File, desde: string, hasta: string) {
  if (!archivo.size || archivo.size > 10 * 1024 * 1024 || !/\.pdf$/i.test(archivo.name)) {
    throw new ErrorEstadoPdf("Selecciona un PDF de hasta 10 MB.");
  }
  const sesion = captureAuthOperationScope();
  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new ErrorEstadoPdf("No se pudo leer el PDF."));
    reader.readAsDataURL(archivo);
  });
  sesion.assertCurrent();
  await comprobarDestino(cuenta, desde, hasta);
  sesion.assertCurrent();
  const original = estado.parse(await operar(cuenta, "recibir", { desde, hasta, base64 }));
  sesion.assertCurrent();
  return entregar(cuenta, original);
}

export async function revisarEnServidor(cuenta: string, actual: EstadoPdf, lectura: LecturaPdf) {
  const { id, version, support } = actual;
  const cotejo = evaluacionPdf.parse(await operar(cuenta, "cotejar", { id, version, lectura: lecturaPdf.parse(lectura) }));
  if (cotejo.estado !== id || cotejo.anterior !== version || cotejo.soporte !== support)
    throw new ErrorEstadoPdf(errores.LC_PDF_COTEJO);
  return cotejo;
}
export async function consultarHistorialPdf(cuenta: string, id: string) {
  return historialPdf.parse(await operar(cuenta, "historial", { id }));
}
export async function guardarLecturaPdf(
  cuenta: string, id: string, version: number, lectura: LecturaPdf,
  entrada: "ia" | "manual" | { origen: "manual"; decision: DecisionPdf },
) {
  const { origen, decision } = typeof entrada === "string" ? { origen: entrada, decision: undefined } : entrada;
  const sesion = captureAuthOperationScope();
  if (lectura.status === "verified" && !decision) throw new ErrorEstadoPdf(errores.LC_PDF_COTEJO);
  const guardado = estado.parse(await operar(cuenta, "lectura", {
    id, version, lectura: lecturaPdf.parse(lectura), origen, ...(decision && { decision }),
  }));
  sesion.assertCurrent();
  return entregar(cuenta, guardado);
}
