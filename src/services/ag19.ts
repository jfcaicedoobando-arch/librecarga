import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { toDbJson } from "@/lib/supabase/cast";
import { clienteConciliacion } from "./conciliacion2027";

export interface SolicitudAg19 {
  clave: string;
  cuenta: string;
  linea: string;
  statementId: string;
  version: number;
  motivo: string;
  cliente?: string;
  documentos?: string[];
  movimiento?: string;
  tipoCambio?: number;
}

const id = z.guid();
const factura = z.object({
  folio: z.string(), uuid: id, subtotal: z.number(), iva: z.number(), total: z.number(),
  totalMigrado: z.number().nullable(), estado: z.string(), bloqueo: z.string().nullable(),
});
const propuesta = z.object({
  id, cuenta: id, linea: id, fecha: z.iso.date(), moneda: z.literal("USD"), importe: z.number(),
  modo: z.enum(["historico", "ignorado"]), movimiento: id.nullable(), cliente: id.nullable(),
  nombreCliente: z.string().nullable(), tipoCambio: z.number().nullable(), referencia: z.string(),
  conceptoIgnorado: z.string().nullish(), motivoIgnorar: z.string().nullish(),
  referenciaMovimiento: z.string().nullable(), motivo: z.string(), saldo: z.number(), efecto: z.number(),
  vence: z.string(), revision: z.string(), bloqueo: z.string().nullable(), facturas: z.array(factura),
  acuse: z.object({ movimiento: id, aplicacion: id }).nullable(),
});
export type PropuestaAg19 = z.infer<typeof propuesta>;

const errores = new Map([
  ["AG19_PERMISO", "Verifica la empresa activa y tus permisos contables."],
  ["AG19_CAMBIO", "La información cambió o la propuesta venció. Vuelve a revisar el abono."],
  ["AG19_MOVIMIENTO", "Ya existe un apunte posible o tiene vínculos. Revisa su origen antes de continuar."],
  ["AG19_AVISO", "Adjunta el aviso en PDF de hasta 4 MB y confirma las comprobaciones."],
  ["AG19_XML", "Revisa el cliente, los XML del expediente y la identidad de las facturas."],
  ["AG19_PERIODO", "Revisa la apertura, el cierre y la versión del estado de agosto."],
  ["AG19_DATOS", "Revisa los documentos, la justificación y el tipo de cambio del cobro."],
  ["AG19_REVISAR", "Revisa los documentos, el movimiento y las aplicaciones de la línea."],
]);

export function mensajeAg19(error: unknown) {
  return errores.get(error instanceof Error ? error.message : "") ??
    "No se pudo verificar el resultado. Consulta el historial antes de reintentar.";
}

export async function prepararAg19(s: SolicitudAg19) {
  const sesion = captureAuthDataScope();
  if (!sesion.organizationId) throw new Error("AG19_PERMISO");
  const { data, error } = await supabase.functions.invoke<unknown>("mcp-librecarga/ag19", {
    body: s, headers: { "x-organization-id": sesion.organizationId },
  });
  sesion.assertCurrent();
  if (error) throw error;
  const fallo = z.object({ error: z.string() }).safeParse(data);
  if (fallo.success) throw new Error(fallo.data.error);
  return propuesta.parse(data);
}

async function operar(accion: string, datos: object) {
  const sesion = captureAuthDataScope();
  const { data, error } = await clienteConciliacion().rpc("ag19_erp", {
    p_accion: accion, p_datos: toDbJson(datos),
  });
  sesion.assertCurrent();
  if (error) throw new Error(error.message);
  return data;
}

export async function leerAg19(id: string) {
  return propuesta.parse(await operar("leer", { id }));
}

export async function consultarAg19(linea: string) {
  return propuesta.array().parse(await operar("consultar", { linea }));
}

export async function confirmarAg19(p: PropuestaAg19, pdf: File, revision: { ordenante: boolean; fiscal: boolean }) {
  if (!revision.ordenante || (p.modo === "historico" && !revision.fiscal) ||
    !pdf.size || pdf.size > 4194304 || pdf.type !== "application/pdf") throw new Error("AG19_AVISO");
  const sesion = captureAuthDataScope();
  const archivo = await new Promise<string>((resolve, reject) => {
    const lector = new FileReader();
    lector.onload = () => resolve(String(lector.result).split(",")[1]);
    lector.onerror = () => reject(new Error("AG19_AVISO"));
    lector.readAsDataURL(pdf);
  });
  sesion.assertCurrent();
  return propuesta.parse(await operar("confirmar", { id: p.id, revision: p.revision, archivo, ...revision }));
}

export async function descargarAvisoAg19(id: string) {
  const archivo = z.string().parse(await operar("descargar", { id }));
  const enlace = document.createElement("a");
  enlace.download = "aviso-de-deposito.pdf";
  enlace.href = URL.createObjectURL(new Blob([Uint8Array.from(atob(archivo), v => v.charCodeAt(0))], { type: "application/pdf" }));
  enlace.click();
  setTimeout(() => URL.revokeObjectURL(enlace.href), 1000);
}
