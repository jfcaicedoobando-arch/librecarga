import { z } from "npm:zod@4.6.7";
import { escalares, select } from "./campos.ts";

type Datos = Record<string, unknown>;
const id = z.uuid().transform(v => v.toLowerCase());
const seleccion = {
  cuenta: id.describe("Cuenta bancaria del pago que se conserva."),
  origen: id.describe("Embarque cerrado duplicado."),
  destino: id.describe("Embarque cerrado que conserva la operación."),
  facturaOrigen: id.describe("Compra del origen cuyo pago real se conserva."),
  facturaDestino: id.describe("Compra del destino cuyo pago duplicado se revierte."),
};
const distintos = (p: { origen: string; destino: string; facturaOrigen: string; facturaDestino: string }) =>
  p.origen !== p.destino && p.facturaOrigen !== p.facturaDestino;
const revision = z.string().regex(/^[a-f0-9]{64}$/).describe("Copia la revisión de lc_previsualizar_consolidacion.");
const borrador = z.strictObject({ ...seleccion, revision }).refine(distintos);
const accion = "consolidacion_embarques";

// Las cuatro lecturas tienen acciones propias del servicio. Sólo la solicitud completa
// puede pasar por preparar, y la decisión pertenece a la persona que revisa en el ERP.
const lecturas = [
  {
    name: "lc_previsualizar_consolidacion",
    description: "Compara dos embarques cerrados, compras, pagos y documentos. Revisa apto, bloqueos y costosRetirar antes de usar revision en los tres borradores. Solo lectura.",
    schema: z.strictObject(seleccion).refine(distintos),
    action: "previsualizar_consolidacion",
  },
  {
    name: "lc_preparar_correccion_pago_proveedor",
    description: "Borrador de revisión del pago. Coteja el pago de facturaOrigen que se conserva y el de facturaDestino que se revertiría. Usa la misma selección y revision. No revierte pagos ni crea solicitudes.",
    schema: borrador,
    action: "preparar_correccion_pago_proveedor",
  },
  {
    name: "lc_preparar_consolidacion_compra",
    description: "Borrador de revisión de las compras, costos residuales y diferencia cambiaria. Usa la misma selección y revision. No modifica costos ni crea solicitudes.",
    schema: borrador,
    action: "preparar_consolidacion_compra",
  },
  {
    name: "lc_preparar_consolidacion_documentos",
    description: "Borrador de revisión del BL House, BL Master y contenedor de los embarques. Usa la misma selección y revision. No cambia archivos ni crea solicitudes.",
    schema: borrador,
    action: "preparar_consolidacion_documentos",
  },
] as const;

const preparar = {
  name: "lc_preparar_consolidacion_embarques",
  description: "Propone una sola consolidación indivisible de los dos embarques cerrados. Coteja los tres borradores y entrega el enlace para revisión y aprobación humana en LibreCarga. No ejecuta cambios ni mueve dinero. Consulta lc_estado con el id.",
  schema: z.strictObject({
    ...seleccion,
    revision,
    clave: id.describe("UUID único de la solicitud. Reutilízalo sólo para recuperar el mismo intento."),
    motivo: z.string().trim().min(20).max(400),
    soporte: z.string().trim().min(10).max(160).regex(/^[^@\r\n]+$/)
      .refine(v => !v.includes("://")).describe("Referencia documental sin datos personales, enlaces ni texto de archivos."),
    costosRetirar: z.array(id).max(10).refine(ids => new Set(ids).size === ids.length)
      .describe("IDs únicos de costos residuales de origen revisados para retirar. Envía [] si no hay ninguno."),
  }).refine(distintos),
  action: "preparar",
  proposalAction: accion,
} as const;

export const herramientasConsolidacion = [...lecturas, preparar] as const;

// La evidencia libre permanece en el ERP. Aplicar el mismo filtro a ambas
// credenciales y a la recuperación posterior del acuse por lc_estado.
function detalle(value: unknown) {
  const out = escalares(value, [
    "accion", "cuenta", "empresa", "banco", "ultimos", "fecha", "linea", "importe", "moneda", "naturaleza",
    "documento", "forma", "metodo", "tipoCambio", "saldo", "saldoFinal", "cartera", "carteraFinal",
    "origen", "destino", "facturaOrigen", "facturaDestino", "pagoOrigen", "pagoDestino", "movimiento",
    "movimientoDuplicado", "costoOrigen", "costoDestino", "houseOrigen", "houseDestino", "expedienteOrigen",
    "expedienteDestino", "folioOrigen", "folioDestino", "fechaDuplicado", "house", "master", "contenedor",
    "folioProveedor", "revision", "importeCostoOrigen", "tipoCambioOrigen", "tipoCambioDestino",
    "diferenciaCostoMxn", "houseReemplazo", "cotizacionOrigen", "apto",
  ]);
  for (const clave of ["costosRetirar", "ventasRetirar"]) {
    const filas = select(value, [clave])[clave];
    if (Array.isArray(filas)) out[clave] = filas.map(c => escalares(c, ["id", "concepto", "importe", "moneda"]));
  }
  const { ventasDestino, bloqueos } = select(value, ["ventasDestino", "bloqueos"]);
  if (Array.isArray(ventasDestino)) out.ventasDestino = ventasDestino.map(v => escalares(v, ["folio", "importe", "moneda"]));
  if (Array.isArray(bloqueos)) out.bloqueos = bloqueos.filter(b => typeof b === "string");
  return out;
}

export function salidaConsolidacion(name: unknown, data: Datos) {
  if (lecturas.some(t => t.name === name)) return detalle(data);
  if (name !== preparar.name && !(name === "lc_estado" && [data, data.resumen, data.acuse]
    .some(v => select(v, ["accion"]).accion === accion))) return;
  return {
    ...escalares(data, ["id", "cuenta", "fecha", "estado", "version", "vence"]),
    resumen: data.resumen == null ? null : detalle(data.resumen),
    acuse: data.acuse == null ? null : escalares(data.acuse, [
      "accion", "solicitud", "estado", "fecha", "version", "origen", "destino", "expedienteOrigen", "expedienteDestino",
      "factura", "pago", "importe", "moneda", "movimiento",
    ]),
  };
}
