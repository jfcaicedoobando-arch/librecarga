import { publicacionUsdFiscal } from "./publicacionUsdFiscal.ts";
import { z } from "npm:zod@4.6.7";
import { prepararSustitucion, revisionSustitucion, type Cobro } from "./documentoSustituto.ts";

type Descargar = (ruta: string) => Promise<Blob | null>;
type Factura = Parameters<typeof prepararSustitucion>[1];
type Propuesta = ReturnType<typeof prepararSustitucion>;
const huella = z.string().regex(/^[0-9a-f]{64}$/);
const fecha = z.iso.date();
const sumas = z.object({ pagosPrevios: z.number().nonnegative(), numeroPagosPrevios: z.number().int().nonnegative(),
  notasCredito: z.number().nonnegative() });
const fuente = z.object({
  versionBanco: huella, versionFuente: huella, conciliado: z.boolean(), fechaDisputada: z.boolean(),
  ...sumas.shape, factura: z.object({ factura_xml_backup_path: z.string().nullable(),
    // Un dato ausente llega como null al cotejo y bloquea la operación con el resto de las fechas verificadas.
    total: z.number().positive(), fecha_emision: z.string().transform(v => v.slice(0, 10)).pipe(fecha).nullable().catch(null) }),
  dof: z.object({ fecha, origen: z.string().nullish(), fuente: z.string().nullish(), fecha_publicacion_usd: fecha.nullish(), usd_mxn: z.number() }).nullable(),
});
const guardada = z.object({
  version: z.literal(2), versionBanco: huella, versionFuente: huella,
  calculo: z.object({ tipoCambio: z.number(), fecha, fuente: z.string(), conciliado: z.literal(true) }),
  evidencia: sumas,
});
const soporte = z.strictObject({
  tipoCambio: z.number().min(5).max(40).multipleOf(0.000001),
  referencia: z.string().trim().min(8).max(120).regex(/^[\p{L}\p{N} ._/#()-]+$/u),
});

export function aplicaFiscal(p: Cobro, f: Factura) {
  return p.moneda === "USD" && f.moneda === "USD";
}

function tasa(d: z.infer<typeof fuente>, pago: string, manual: unknown) {
  if (manual !== undefined) {
    const r = soporte.safeParse(manual);
    if (!r.success) throw new Error("REP_TASA");
    return { tipoCambio: r.data.tipoCambio, fuente: "Soporte · " + r.data.referencia };
  }
  const publicacion = publicacionUsdFiscal(d.dof, pago);
  if (!d.dof || !publicacion) throw new Error("REP_TASA");
  return { tipoCambio: d.dof.usd_mxn, fuente: "DOF · " + publicacion };
}

async function leer(descargar: Descargar, ruta: string | null, esperada: string) {
  if (!ruta || ruta.toLowerCase() !== esperada.toLowerCase()) throw new Error("REP_XML");
  const archivo = await descargar(ruta);
  if (!archivo || !archivo.size || archivo.size > 2_000_000) throw new Error("REP_XML");
  return archivo.text();
}

interface Opciones { descargar: Descargar; soporte?: unknown; intento?: unknown }
function corte(d: z.infer<typeof fuente>, fecha: string, opciones: Opciones) {
  if (opciones.intento != null) return guardada.parse(opciones.intento);
  if (d.fechaDisputada) throw new Error("REP_FECHA");
  return { versionBanco: d.versionBanco, versionFuente: d.versionFuente, evidencia: sumas.parse(d),
    calculo: { ...tasa(d, fecha, opciones.soporte), fecha, conciliado: d.conciliado } };
}

// Sólo el servicio autenticado puede pasar un respaldo manual o retomar un intento ya reservado.
export async function calcularFiscalRep(p: Cobro, f: Factura, emisor: string, raw: unknown, opciones: Opciones) {
  const d = fuente.parse(raw);
  const { descargar } = opciones;
  const { versionBanco, versionFuente, evidencia, calculo: respaldo } = corte(d, p.fecha_pago, opciones);
  const [xml, xmlFactura] = await Promise.all([
    leer(descargar, p.rep_xml_backup_path, p.organization_id + "/rep/" + p.uuid_rep + ".xml"),
    leer(descargar, d.factura.factura_xml_backup_path, p.organization_id + "/emitidas/" + f.uuid_fiscal + ".xml"),
  ]);
  const propuesta = prepararSustitucion(p, f, xml, emisor, {
    ...evidencia, xmlFactura, ...respaldo, versionBanco, versionFuente,
    totalFactura: d.factura.total, fechaFactura: d.factura.fecha_emision,
  });
  const calculo = propuesta.vista.fiscal;
  if (!calculo || !propuesta.huellas) throw new Error("REP_XML");
  const fiscal = { version: 2, versionBanco, versionFuente, calculo, huellas: propuesta.huellas, evidencia };
  const base = await revisionSustitucion(p, emisor, propuesta);
  const bytes = new TextEncoder().encode(base + ":" + versionFuente);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  const revision = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
  return { propuesta, revision, fiscal };
}

export function diferenciaRep(v: Propuesta["vista"]) {
  return v.fiscal ? v.fiscal.diferencias.length > 0 : v.anterior !== v.recibido;
}

// Sólo salen campos de presentación. Las huellas del banco y de los XML son privadas.
export function publicarVistaRep(v: Propuesta["vista"]) {
  if (!v.fiscal) return v;
  const { versionBanco: _version, ...fiscal } = v.fiscal;
  return { ...v, fiscal };
}

const mensajes: Record<string, string> = {
  REP_ACTIVO: "Ya existe una propuesta o sustitución. Consulta el estado y continúa desde el cobro en LibreCarga.",
  REP_ORIGEN: "No se pudo verificar el origen del cobro en esta cuenta. Revisa la apertura y el periodo en Tesorería. Conserva el cobro existente.",
  REP_VERSION: "Cambió la revisión. Obtén otra vista previa antes de preparar.",
  REP_COINCIDE: "No se detectaron diferencias que justifiquen sustituir este REP.",
  REP_TASA: "Falta una tasa respaldada para la fecha de pago. Revisa el catálogo DOF o captura el tipo de cambio y la referencia de soporte.",
  REP_BANCO: "Verifica en Tesorería que la cuenta sea correcta y que las aplicaciones vigentes cubran todo el cobro. Conserva el cobro existente.",
  REP_FECHA: "La fecha del abono difiere del pago. Aclara el periodo y la fecha en Tesorería antes de sustituir.",
  REP_FECHA_FACTURA: "Revisa la fecha de emisión de la factura en su XML y compárala con la factura registrada y la fecha del cobro.",
  REP_IDENTIDAD: "El XML de la factura o del REP no corresponde a este cobro. Revisa los folios y las monedas.",
  REP_XML: "Falta el XML verificable de la factura o del REP. Revisa los respaldos de ambos comprobantes.",
  REP_PARCIALIDAD: "Revisa pagos anteriores, notas de crédito y saldo a la fecha de esta parcialidad.",
  REP_IMPUESTOS: "Los impuestos no cuadran con la factura. Solicita el desglose a Contabilidad.",
  REP_RETENCIONES: "El documento incluye retenciones. Pide a Contabilidad que valide los importes retenidos antes de sustituir el REP.",
  REP_REPARTO: "La factura combina tratamientos de IVA. Contabilidad debe identificar la base y el IVA aplicados en los pagos y notas de crédito anteriores.",
  REP_PERFIL: "No se pudo reconstruir este tratamiento fiscal. Pide a Contabilidad que revise los impuestos de cada concepto de la factura.",
  REP_TOTALES: "El total en pesos del XML nuevo difiere del aprobado. Revisa ambos comprobantes con Contabilidad antes de cancelar el original.",
};
export function mensajeFiscalRep(codigo: string) {
  return Object.hasOwn(mensajes, codigo) ? mensajes[codigo] : undefined;
}
