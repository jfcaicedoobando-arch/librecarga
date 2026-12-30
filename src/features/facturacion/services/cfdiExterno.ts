import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { z } from "zod";
import { clienteConciliacion } from "@/services/conciliacion2027";
import type { Json } from "@/integrations/supabase/types";
import { compararImporteXml, type FacturaMigrada } from "../domain/compararImporteXml";

const concepto = z.object({
  linea: z.number(), importe: z.number(), descripcion: z.string(), objeto: z.string(),
  iva: z.number().nullable(), tasa: z.number().nullable(), factor: z.string().nullable(),
});
const resumen = z.object({
  uuid: z.string(), tipo: z.enum(["I", "E", "P"]), fecha: z.string(), total: z.number(), moneda: z.string(),
  emisor: z.string(), receptor: z.string(), folio: z.string().nullable(), metodo: z.string().nullable(),
  serie: z.string().nullable(), tc: z.number().nullable(), conceptos: z.array(concepto).optional(),
  aplicacion: z.object({ importe: z.number(), moneda: z.string(), parcialidad: z.number(), fecha: z.string() }).optional(),
});
const documento = z.object({
  id: z.string(), fuente: z.string(), pendientes: z.boolean(), desde: z.string(), pago: z.string().nullable(), resumen, corte: z.string(), nota: z.string().nullable(),
});
const expediente = z.object({
  propuesta: z.object({ moneda: z.string(), diferencia: z.number(), motivo: z.string(), fecha: z.string() }).nullish(),
  editable: z.boolean(), revision: z.string(), hoy: z.string(), documentos: z.array(documento),
});
const vista = z.object({
  resumen, revision: z.string(), hoy: z.string(), huella: z.string(), actualizar: z.boolean(),
});
export type ExpedienteExterno = z.infer<typeof expediente>;
export type VistaExterna = z.infer<typeof vista>;
export type DocumentoExterno = z.infer<typeof documento>;

const errores: Record<string, string> = {
  CXCE_XML: "Revisa el XML original CFDI 4.0 con timbre. No debe superar 1 MB.",
  CXCE_IDENTIDAD: "No coinciden emisor, cliente, moneda, fecha o tipo. Verifica primero la factura de ingreso.",
  CXCE_ORIGINAL: "La factura no coincide de forma única o hay una sustitución. Revisa el XML de origen y el tipo de cambio.",
  CXCE_REP: "El recibo no coincide con un único cobro vigente. Revisa fecha, moneda, parcialidad y saldo.",
  CXCE_NC: "Se requiere un egreso vigente en la misma moneda, relacionado sólo con el UUID de la factura.",
  CXCE_CONCEPTO: "Verifica el concepto, su base e impuestos. El egreso requiere revisión de Contabilidad.",
  CXCE_DUPLICADO: "Ya existe un vínculo o la huella cambió. Revisa el expediente antes de continuar.",
  CXCE_REVISION: "La vista previa ya no es válida. Actualiza la factura y repite el cotejo.",
  CXCE_SALDO: "Verifica el saldo abierto, las notas anteriores y el cotejo vigente de ambos XML.",
  CXCE_ACCESO: "Se requiere autorización contable de la empresa activa.",
};

async function consultar(id: string, accion: string, datos: Json, diagnostico?: () => string | null) {
  const sesion = captureAuthDataScope();
  const { data, error } = await clienteConciliacion().rpc("ag09_fiscal", {
    p_factura: id, p_accion: accion, p_datos: datos,
  });
  sesion.assertCurrent();
  if (error && accion === "leer" && error.code === "PGRST202") return null;
  if (error?.message === "CXCE_ORIGINAL") throw new Error(diagnostico?.() ?? errores.CXCE_ORIGINAL);
  if (error) throw new Error(errores[error.message] ?? "No se confirmó el resultado. Actualiza la factura antes de reintentar.");
  return data;
}

// Este filtro evita consultas en la serie nativa. Sólo el servidor reconoce la empresa y el origen.
export function posibleSerieExterna(f: {
  numero: string; serie: string | null; uuid_fiscal: string | null; facturapi_id: string | null; deleted_at: string | null;
}) {
  return !f.serie && !f.uuid_fiscal && !f.facturapi_id && f.deleted_at === null &&
    /^[1-9][0-9]{0,2}$/.test(f.numero) && Number(f.numero) < 950;
}

export async function consultarExterno(id: string) {
  return expediente.nullable().parse(await consultar(id, "leer", {}));
}

export async function cotejarXml(id: string, archivo: File, fuente: string, migrada?: FacturaMigrada) {
  if (!archivo.name.toLowerCase().endsWith(".xml") || !archivo.size || archivo.size > 1048576) {
    throw new Error(errores.CXCE_XML);
  }
  const sesion = captureAuthDataScope();
  const xml = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await archivo.arrayBuffer());
  sesion.assertCurrent();
  const resultado = vista.parse(await consultar(id, "vista", { xml, fuente },
    () => migrada ? compararImporteXml(xml, migrada) : null));
  return { ...resultado, fuente, xml, verificarSesion: sesion.assertCurrent };
}

export async function confirmarExterno(id: string, datos: Awaited<ReturnType<typeof cotejarXml>>, soporte: string, pendientes: boolean) {
  datos.verificarSesion();
  const { revision, xml, fuente, hoy } = datos;
  return z.object({ documento: z.string() }).parse(await consultar(id, "vincular", {
    revision, xml, fuente, soporte, corte: hoy, pendientes, vigente: true, completo: true,
  }));
}

export async function aplicarExterna(id: string, documentoId: string, revision: string, linea: number, soporte: string) {
  return z.object({ nota: z.string() }).parse(await consultar(id, "aplicar", {
    id: documentoId, revision, linea, soporte, autorizar: true,
  }));
}
