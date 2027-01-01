import { z } from "npm:zod@4.6.7";
import { codigo, fecha, importe } from "./paginas.ts";

export const permisosCompras = ["capturar_nacional", "aprobar_inicial", "aplicar_remanente"] as const;
const id = z.uuid().toLowerCase();
const referencia = z.string().trim().regex(/^[A-Za-z0-9_./#-]{1,64}$/).refine(s => !s.includes("//"));
const positivo = (patron: RegExp) => z.string().regex(patron).refine(s => /[1-9]/.test(s));
const comunes = {
  clave: id.describe("UUID nuevo por operación. Conservarlo para recuperar una propuesta sin duplicarla."),
  embarque: id, motivo: z.string().trim().min(20).max(400).describe("Explica el respaldo y diferencia inferencias de documentos emitidos."),
};
const captura = z.strictObject({
  ...comunes, costo: id, proveedor: id, categoria: id, moneda: z.enum(["MXN", "USD"]), fecha,
  tipoCambio: positivo(/^(0|[1-9]\d{0,3})(\.\d{1,4})?$/), referencia, cantidad: z.int().positive().max(999999999),
  unitario: positivo(/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/), origen: z.enum(["inferencia", "documento"]),
  soporte: referencia.describe("BL Master o House exacto para inferencia. UUID de documento verificado para documento."),
}).refine(p => p.origen !== "documento" || id.safeParse(p.soporte).success)
  .refine(p => p.moneda !== "MXN" || /^1(\.0+)?$/.test(p.tipoCambio));
const aprobacion = z.strictObject({ ...comunes, factura: id });
const remanente = z.strictObject({
  ...comunes, factura: id, anticipo: id, importe: positivo(/^(0|[1-9]\d{0,11})(\.\d{1,2})?$/),
});
const decision = { id, revision: z.string().regex(/^[a-f0-9]{64}$/) };
const instruccion = " Solicita autorización humana individual para esta revisión exacta. Si se pierde la respuesta, consulta lc_estado con familia operativa e id.";

export const opcionesCompras = [
  {
    name: "lc_insumos_compra_no_fiscal", paso: "insumos_compra", permiso: "capturar_nacional",
    schema: z.strictObject({ embarque: id }),
    description: "Consulta categorías activas, BL y documentos verificables del expediente para preparar la compra nacional.",
  },
  {
    name: "lc_consultar_remanentes_anticipo", paso: "remanentes", permiso: "aplicar_remanente",
    schema: z.strictObject({ embarque: id, proveedor: id }),
    description: "Muestra importes originales, aplicaciones previas, saldos y conciliación de anticipos del proveedor y embarque. Si posibleDuplicado es verdadero, revisa el origen antes de continuar.",
  },
  {
    name: "lc_preparar_captura_no_fiscal", paso: "preparar", permiso: "capturar_nacional",
    schema: captura.transform(p => ({ ...p, accion: "capturar_nacional" })),
    description: "Previsualiza una compra nacional sin XML ni UUID sobre un costo libre. Verifica soporte, fecha, moneda, paridad y cantidades. Quedará pendiente de aprobación.",
  },
  {
    name: "lc_preparar_aprobacion_inicial", paso: "preparar", permiso: "aprobar_inicial",
    schema: aprobacion.transform(p => ({ ...p, accion: "aprobar_inicial" })),
    description: "Comprueba una captura no fiscal pendiente y su costo para la primera aprobación. Excluye reaprobaciones.",
  },
  {
    name: "lc_preparar_remanente_anticipo", paso: "preparar", permiso: "aplicar_remanente",
    schema: remanente.transform(p => ({ ...p, accion: "aplicar_remanente" })),
    description: "Previsualiza la aplicación parcial o total de un remanente conciliado. Muestra el cargo existente, fecha, paridad y saldos. Puede ocurrir el cierre automático ordinario.",
  },
  {
    name: "lc_capturar_compra_no_fiscal", paso: "capturar_nacional", permiso: "capturar_nacional",
    schema: z.strictObject({ ...decision, autorizacion: z.literal("CAPTURAR COMPRA NO FISCAL") }),
    description: "Registra la compra nacional pendiente y vincula el costo revisado sin emitir CFDI ni crear un pago." + instruccion,
  },
  {
    name: "lc_aprobar_compra_inicial", paso: "aprobar_inicial", permiso: "aprobar_inicial",
    schema: z.strictObject({ ...decision, autorizacion: z.literal("APROBAR COMPRA INICIAL") }),
    description: "Aprueba por primera vez la captura pendiente revisada. El pago requiere otra decisión." + instruccion,
  },
  {
    name: "lc_aplicar_remanente_anticipo", paso: "aplicar_remanente", permiso: "aplicar_remanente",
    schema: z.strictObject({ ...decision, autorizacion: z.literal("APLICAR REMANENTE") }),
    description: "Aplica el importe revisado del anticipo a la compra aprobada y comprueba el cierre. Conserva los movimientos existentes." + instruccion,
  },
] as const;

const item = z.object({ id, nombre: z.string() });
const insumos = z.object({
  embarque: id, blMaster: z.string().nullish(), blHouse: z.string().nullish(),
  categorias: z.array(item), documentos: z.array(item),
});
const procedencia = {
  anticipo: id, cuenta: id.nullish(), movimiento: id.nullish(), vinculo: id.nullish(), linea: id.nullish(),
  statementId: id.nullish(), versionDocumento: z.int().nullish(), tipoCambio: importe.nullish(),
  original: importe, moneda: z.string(), fechaBanco: fecha,
};
const consulta = z.object({
  embarque: id, proveedor: id, anticipos: z.array(z.object({
    ...procedencia, conciliado: z.boolean(), posibleDuplicado: z.literal(true).optional(),
    disponible: importe, aplicado: importe, estado: z.string(),
    aplicaciones: z.array(z.object({
      aplicacion: id, factura: id, pago: id.nullish(), importe, fechaAplicacion: fecha,
    })),
  })),
});

type Data = Record<string, unknown>;
export function consultaCompras(paso: string, data: Data, args: Data) {
  if (paso !== "remanentes" && paso !== "insumos_compra") return;
  const salida = paso === "remanentes" ? consulta.parse(data) : insumos.parse(data);
  if (salida.embarque !== args.embarque || ("proveedor" in salida && salida.proveedor !== args.proveedor)) {
    throw Error("MCP_VERSION");
  }
  return salida;
}

const saldos = z.object({ saldoAnticipo: importe, saldoFactura: importe, saldoCuenta: importe });
const detalle = z.object({
  ...procedencia, aplicacion: id, pago: id, proveedor: id, categoria: id, factura: id, costo: id, fecha,
  referencia, soporte: referencia, origen: z.enum(["inferencia", "documento"]), cantidad: z.int(), unitario: importe,
  total: z.number(), subtotal: z.number(), saldo: z.number(), fiscal: z.literal(false), aprobacion: codigo,
  fechaAplicacion: fecha, importe, antes: saldos, despues: saldos, folioInterno: z.string(),
  cierre: z.object({ automatico: z.boolean(), registro: id.optional(), bloqueos: z.array(codigo) }),
}).partial();

export function salidaCompras(accion: string, data: unknown) {
  if (!permisosCompras.some(p => p === accion)) return {};
  return detalle.parse(data);
}

const alta = z.object({
  proveedor: id, costo: id, categoria: id, moneda: z.enum(["USD", "MXN"]), fiscal: z.literal(false),
  cantidad: z.int().positive(), unitario: importe, tipoCambio: importe, fecha, referencia,
  soporte: referencia, origen: z.enum(["inferencia", "documento"]), total: z.number(), saldo: z.number(),
});
const aplicacion = z.object({
  ...procedencia, tipoCambio: importe, proveedor: id, factura: id, importe, cuenta: id, movimiento: id, vinculo: id,
  linea: id, statementId: id, versionDocumento: z.int(), fechaAplicacion: fecha, antes: saldos, despues: saldos,
});
const recibo = z.object({ id, accion: z.string(), embarque: id, factura: id, vinculo: id, canal: z.literal("mcp") });

function mismaOperacion(origen: Data, respuesta: Data, campos: string[]) {
  if (campos.some(k => Object.hasOwn(origen, k) && origen[k] != null && origen[k] !== respuesta[k])) {
    throw Error("MCP_VERSION");
  }
}

function comprobarAplicacion(acuse: unknown) {
  const { cierre, estadoEmbarque } = z.object({
    aplicacion: id, pago: id, estadoEmbarque: z.string(),
    cierre: z.object({ automatico: z.boolean(), registro: id.optional(), bloqueos: z.array(codigo) }),
  }).parse(acuse);
  if (cierre.automatico !== !!cierre.registro || cierre.automatico !== (estadoEmbarque === "Cerrado") ||
    cierre.automatico === !!cierre.bloqueos.length) throw Error("MCP_VERSION");
}

function cotejarVista(data: Data) {
  const aplicar = data.accion === "aplicar_remanente";
  const esquema = aplicar ? aplicacion : alta;
  const propuesta = esquema.parse(data);
  if (!aplicar && data.aprobacion !== "pendiente") throw Error("MCP_VERSION");
  if (data.accion === "aprobar_inicial") id.parse(data.factura);
  if (!data.acuse) return;
  const resultado = recibo.parse(data.acuse);
  mismaOperacion(data, resultado, ["id", "accion", "embarque", "factura", "vinculo"]);
  if (JSON.stringify(esquema.parse(data.acuse)) !== JSON.stringify(propuesta)) throw Error("MCP_VERSION");
  if (aplicar) comprobarAplicacion(data.acuse);
  else z.object({ aprobacion: z.literal(data.accion === "aprobar_inicial" ? "aprobada" : "pendiente") }).parse(data.acuse);
}

export function verificarCompra(paso: string, data: Data, args: Data) {
  if (!permisosCompras.some(p => p === data.accion || p === paso || p === args.accion)) return;
  const esperada = paso === "preparar" ? args.accion : paso === "estado" ? data.accion : paso;
  if (esperada !== data.accion) throw Error("MCP_VERSION");
  mismaOperacion(args, data, ["id", "revision", "embarque", "factura", "anticipo"]);
  const registrada = data.estado === "registrada";
  if (registrada !== !!data.acuse) throw Error("MCP_VERSION");
  if (data.elegible || registrada) cotejarVista(data);
}
