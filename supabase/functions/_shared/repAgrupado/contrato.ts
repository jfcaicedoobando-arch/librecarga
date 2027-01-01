import { z } from "npm:zod@4.6.7";

const mensajes = {
  DATOS: "Selecciona un abono y de 2 a 10 facturas con sus notas. Usa XML de hasta 256 KiB y 1 MiB en conjunto.",
  PERMISO: "Revisa la organización activa y el permiso fiscal del usuario o de la conexión.",
  DOCUMENTOS: "Verifica los XML originales. Se requieren facturas PPD sin serie en MXN, IVA 16% y, en su caso, una nota 01 por factura.",
  CLIENTE: "Revisa que el emisor y el único cliente activo coincidan con el RFC, razón social, régimen y código postal de los XML.",
  CAMBIO: "Revisa el abono disponible, la fecha, los saldos netos y los antecedentes de cada documento.",
  VIGENCIA: "No se confirmó la vigencia sin cancelación en trámite de todos los comprobantes ante el SAT.",
  REVISION: "Cambió el expediente. Vuelve a revisar el desglose antes de autorizar.",
  DUPLICADO: "Hay un REP anterior o un documento ya utilizado. Revisa los antecedentes antes de continuar.",
  PROVEEDOR: "No se pudo comprobar la identidad del emisor o los antecedentes en Facturapi. No se solicitó el timbrado.",
  PENDIENTE: "Consulta el estado del abono para recuperar el resultado. No vuelvas a registrar el cobro ni a emitir el REP.",
};
export class ErrorAgrupado extends Error {
  constructor(readonly codigo: keyof typeof mensajes) {
    super(mensajes[codigo]);
  }
}

export function exigir(condicion: unknown, codigo: keyof typeof mensajes = "DOCUMENTOS"): asserts condicion {
  if (!condicion) throw new ErrorAgrupado(codigo);
}

const id = z.guid().toLowerCase();
export const horaPago = z.iso.time({ precision: 0 });
const revision = z.string().regex(/^[a-f0-9]{64}$/);
const fuente = {
  movimiento: id,
  horaPago: horaPago.optional(),
  xmls: z.array(z.string().min(100).max(262144)).min(2).max(12).optional(),
  documentos: z.array(id).min(2).max(12).optional(),
};
const solicitud = z.discriminatedUnion("paso", [
  z.strictObject({ paso: z.literal("consultar"), movimiento: id }),
  z.strictObject({ paso: z.literal("previsualizar"), ...fuente }),
  z.strictObject({ paso: z.literal("timbrar"), ...fuente, revision, sinPrevios: z.literal(true),
    autorizacion: z.literal("TIMBRAR REP AGRUPADO") }),
]);
export function leerSolicitud(datos: unknown) {
  const s = solicitud.safeParse(datos);
  exigir(s.success, "DATOS");
  if (s.data.paso !== "consultar") exigir(!!s.data.xmls !== !!s.data.documentos, "DATOS");
  return s.data;
}
export type Solicitud = ReturnType<typeof leerSolicitud>;
export type Actor = { org: string; actor: string; acceso: string | null };

const dinero = z.number().finite().positive().max(99999999999.99);
const fecha = z.iso.date();
const resumen = z.object({
  movimiento: id, fecha, importe: dinero, moneda: z.literal("MXN"), emisor: z.string(), receptor: z.string(), cliente: id,
  facturas: z.array(z.object({
    uuid: id, folio: z.string(), fecha, original: dinero, credito: z.number().nonnegative(),
    aplicado: dinero, base: dinero, iva: dinero, saldo: z.literal(0),
  })).min(2).max(10),
  notas: z.array(z.object({ uuid: id, factura: id, importe: dinero, fecha })),
});
export type Resumen = z.infer<typeof resumen>;
export const expediente = z.object({
  movimiento: id, cuenta: id, fecha, importe: dinero, emisor: z.string(),
  version: z.string().min(1), nuevo: z.boolean().default(false),
  estado: z.enum(["disponible", "reservado", "emitido", "aplicado"]),
  revision: revision.nullish(), resumen: resumen.nullish(), proveedor: z.string().nullish(),
  rep: id.nullish(), folio: z.string().nullish(), verificado: z.string().nullish(),
});
export type Expediente = z.infer<typeof expediente>;
export type Cliente = { id: string; rfc: string; nombre: string; regimen: string; cp: string };
export type Documento = { uuid: string; total: number; xml: string };
export type Vista = { resumen: Resumen; cliente: Cliente; documentos: Documento[] };
export type Paso = "contexto" | "validar" | "reservar" | "registrar" | "finalizar";
