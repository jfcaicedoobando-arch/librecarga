import { z } from "zod";
import { consultarAG06 } from "@/services/ag06";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import type { EntranteParaCaptura } from "../types/entranteCaptura";
import type { CrearFacturaProveedorInput } from "./proveedorFacturas.crud";
import { listarFacturasEntrantesPorEmbarque } from "./facturasEntrantes";

const datosFactura = z.object({
  entrante: z.uuid(), proveedor: z.uuid(), embarque: z.uuid(), costo: z.uuid(),
  folio: z.string().trim().min(1), fecha: z.iso.date(), importe: z.number().positive(),
  moneda: z.literal("USD"), tipoCambio: z.number().positive(), motivo: z.string().trim().min(1),
});

export type PropuestaFacturaBuzon = z.infer<typeof datosFactura> & {
  id: string; version: string; concepto: string;
};

export async function leerPropuestaFacturaBuzon(id: string, org: string) {
  const scope = captureAuthOperationScope();
  const propuesta = await consultarAG06(id);
  scope.assertCurrent();
  if (propuesta.accion !== "factura_proveedor" || propuesta.id !== id) {
    throw new Error("La propuesta no corresponde a una captura de factura.");
  }
  if (propuesta.estado !== "pendiente" || propuesta.facturaId) {
    return { propuesta, revision: null };
  }
  const datos = datosFactura.parse(propuesta.datos);
  const concepto = z.string().trim().min(1).parse(propuesta.resumen.concepto);
  // La lista general sólo incluye los 200 documentos más antiguos.
  const documentos = await listarFacturasEntrantesPorEmbarque(datos.embarque);
  scope.assertCurrent();
  const row = documentos.find((d) => d.id === datos.entrante && d.organization_id === org &&
    d.embarque_id === datos.embarque && d.proveedor_id === datos.proveedor &&
    d.estado === "por_capturar" && !d.proveedor_factura_id && !d.xml_path && !d.uuid_fiscal &&
    d.archivo_path.toLowerCase().endsWith(".pdf"));
  if (!row) throw new Error("Ya no hay un PDF pendiente que coincida con la propuesta.");
  return { propuesta, revision: { row, captura: { ...datos, id, version: propuesta.version, concepto } } };
}

export function prepararFacturaBuzon(entrada: EntranteParaCaptura, p: PropuestaFacturaBuzon): EntranteParaCaptura {
  return {
    ...entrada, propuesta: p,
    conceptosSugeridos: [{ conceptoCostoId: p.costo, concepto: p.concepto, monto: p.importe, moneda: p.moneda }],
  };
}

function comprobarImportes(p: PropuestaFacturaBuzon, factura: CrearFacturaProveedorInput) {
  if (factura.moneda !== p.moneda || factura.tipo_cambio_usd !== p.tipoCambio ||
      factura.total !== p.importe || factura.subtotal !== p.importe ||
      factura.iva || factura.ieps || factura.retenciones) {
    throw new Error("Verifica el importe en USD, los impuestos y el tipo de cambio de la propuesta.");
  }
  const lineas = factura.vinculosAtomicos;
  if (lineas?.length !== 1 || lineas[0].concepto_costo_id !== p.costo || lineas[0].monto !== p.importe) {
    throw new Error("Vincula el importe completo al único costo de la propuesta antes de autorizar.");
  }
}

/** Se ejecuta después de las validaciones del asistente y antes de insertar la factura. */
export async function validarAntesDeCrearDesdeBuzon(entrada: EntranteParaCaptura, factura: CrearFacturaProveedorInput) {
  if ((entrada.proveedorId && entrada.proveedorId !== factura.proveedor_id) ||
      (factura.embarque_id && entrada.embarqueId !== factura.embarque_id)) {
    throw new Error("La factura debe coincidir con el proveedor y el expediente del buzón. Revisa el documento.");
  }
  const p = entrada.propuesta;
  if (!p) return;
  if (entrada.id !== p.entrante || factura.proveedor_id !== p.proveedor || factura.embarque_id !== p.embarque ||
      factura.folio_proveedor !== p.folio || factura.fecha_emision !== p.fecha || factura.uuid_fiscal) {
    throw new Error("El proveedor, el expediente, el folio y la fecha deben coincidir con la propuesta del PDF.");
  }
  comprobarImportes(p, factura);
  await comprobarVigencia(p);
}

async function comprobarVigencia(p: PropuestaFacturaBuzon) {
  const scope = captureAuthOperationScope();
  const actual = await consultarAG06(p.id);
  scope.assertCurrent();
  if (actual.id !== p.id || actual.version !== p.version || actual.accion !== "factura_proveedor" ||
      actual.estado !== "pendiente" || actual.facturaId) {
    throw new Error("La propuesta cambió o ya se procesó. Cierra la captura y vuelve a consultarla.");
  }
}
