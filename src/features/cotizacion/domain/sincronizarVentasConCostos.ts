import type { FilaCostoLocal, ConceptoVentaCotizacion } from "@/features/cotizacion/types";
import { esTipoIvaSat, tasaParaTotales } from "@/lib/financial/tipoIvaSat";
import { buildConceptosFromCostos } from "./cotizacion.conceptos";
import { calcularTotalConIVA, resolverTasaConcepto, subtotalLinea } from "@/lib/financial/financialUtils";

/** A draft's unknown lineage requires a user choice, never a match by text/amount. */
export function prepararCostosConOrigen(costos: FilaCostoLocal[], ventas: ConceptoVentaCotizacion[]): FilaCostoLocal[] {
  const hayVentas = ventas.some(v => v.descripcion?.trim());
  return costos.map(c => ({ ...c, origen_venta_id: c.origen_venta_id || crypto.randomUUID(),
    venta_vinculo_pendiente: hayVentas && !ventas.some(v => !!c.origen_venta_id && v.origen_costo_id === c.origen_venta_id) }));
}

function cambioProducto(costo: FilaCostoLocal, previo?: FilaCostoLocal) {
  return previo && costo.clave_sat && (previo.concepto !== costo.concepto ||
    previo.clave_sat !== costo.clave_sat || previo.tipo_iva !== costo.tipo_iva);
}

function patchIvaCosto(venta: ConceptoVentaCotizacion, costo: FilaCostoLocal, tasaIva: number, previo?: FilaCostoLocal) {
  // Al reabrir un borrador, el costo sólo conserva el nombre. La elección
  // explícita del catálogo repone juntos producto, clave y tratamiento.
  if (cambioProducto(costo, previo) && esTipoIvaSat(costo.tipo_iva)) {
    const tasa = costo.tasa_iva_aplicada ?? tasaParaTotales(costo.tipo_iva, tasaIva);
    const anterior = venta.iva_previo ?? venta.tipo_iva;
    return {
      descripcion: costo.concepto,
      clave_sat: costo.clave_sat,
      tipo_iva: costo.tipo_iva,
      aplica_iva: tasa > 0,
      tasa_iva_aplicada: tasa,
      iva_previo: esTipoIvaSat(anterior) && anterior !== costo.tipo_iva ? anterior : undefined,
    };
  }
  if (
    !previo ||
    previo.aplica_iva === undefined ||
    costo.aplica_iva === undefined ||
    previo.aplica_iva === costo.aplica_iva
  ) {
    return null;
  }
  return {
    aplica_iva: costo.aplica_iva,
    tasa_iva_aplicada: costo.aplica_iva ? (costo.tasa_iva_aplicada ?? tasaIva) : 0,
  };
}

export function actualizarVentaVinculada(venta: ConceptoVentaCotizacion, costo: FilaCostoLocal, tasaIva: number, previo?: FilaCostoLocal): ConceptoVentaCotizacion {
  const cambiaCantidad = !previo || previo.cantidad !== costo.cantidad;
  const cambiaPrecio = !previo || previo.precio_venta !== costo.precio_venta;
  const ivaPatch = patchIvaCosto(venta, costo, tasaIva, previo);
  const actualizada = { ...venta, origen_costo_id: costo.origen_venta_id ?? undefined,
    cantidad: cambiaCantidad ? costo.cantidad : venta.cantidad,
    precio_unitario: cambiaPrecio ? costo.precio_venta : venta.precio_unitario,
    moneda: !previo || previo.moneda !== costo.moneda ? costo.moneda : venta.moneda,
    ...(ivaPatch ?? {}),
  };
  return { ...actualizada, total: cambiaCantidad || cambiaPrecio || ivaPatch !== null
    ? calcularTotalConIVA(subtotalLinea(actualizada.cantidad, actualizada.precio_unitario), resolverTasaConcepto(actualizada, actualizada.tasa_iva_aplicada ?? tasaIva))
    : venta.total };
}

function aplicarCambiosDeTexto(venta: ConceptoVentaCotizacion, costo: FilaCostoLocal, previo?: FilaCostoLocal) {
  if (!previo || previo.concepto !== costo.concepto) venta.descripcion = costo.concepto;
  if (costo.clave_sat !== previo?.clave_sat) venta.clave_sat = costo.clave_sat;
  if (!previo || previo.unidad_medida !== costo.unidad_medida) venta.unidad_medida = costo.unidad_medida;
  if (previo?.notas !== costo.notas) venta.notas = costo.notas;
}

const firma = (c: FilaCostoLocal) => JSON.stringify([c.concepto, c.moneda, c.unidad_medida, c.cantidad, c.precio_venta, c.notas, c.aplica_iva, c.tasa_iva_aplicada, c.tipo_iva, c.clave_sat]);

/** Update only linked changed costs. Manual and unresolved legacy entries survive. */
export function sincronizarVentasConCostos(costos: FilaCostoLocal[], anteriores: FilaCostoLocal[], ventas: ConceptoVentaCotizacion[], tasaIva: number) {
  const activas = new Map(costos.filter(c => c.concepto.trim()).map(c => [c.origen_venta_id, c]));
  const previas = new Map(anteriores.map(c => [c.origen_venta_id, c]));
  const result: ConceptoVentaCotizacion[] = [];
  for (const venta of ventas) {
    if (!venta.origen_costo_id) { if (venta.descripcion?.trim()) result.push(venta); continue; }
    const costo = activas.get(venta.origen_costo_id);
    if (!costo) {
      // Only a known removed source proves the sale was derived from that cost.
      // Orphaned legacy/copy lineage is preserved for explicit review.
      if (!previas.has(venta.origen_costo_id)) result.push(venta);
      continue;
    }
    const previo = previas.get(venta.origen_costo_id);
    if (previo && firma(previo) === firma(costo)) { result.push(venta); continue; }
    const actualizada = actualizarVentaVinculada(venta, costo, tasaIva, previo);
    aplicarCambiosDeTexto(actualizada, costo, previo);
    result.push(actualizada);
  }
  const vinculados = new Set(result.map(v => v.origen_costo_id).filter(Boolean));
  const nuevos = costos.filter(c => {
    if (c.venta_vinculo_pendiente || vinculados.has(c.origen_venta_id ?? "") || !c.concepto.trim()) return false;
    const previo = previas.get(c.origen_venta_id);
    return !previo?.concepto.trim() || (previo.precio_venta === 0 && c.precio_venta > 0);
  });
  const generated = buildConceptosFromCostos(nuevos, tasaIva);
  result.push(...generated.usd, ...generated.mxn);
  return { usd: result.filter(v => v.moneda === "USD"), mxn: result.filter(v => v.moneda === "MXN") };
}
