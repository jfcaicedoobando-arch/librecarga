/**
 * Ola 10 — Constructores puros de los buckets del Estado de Resultados
 * devengado (extraídos de `estadoResultadosDevengado.ts` para respetar el
 * límite de 200 líneas del Power-of-10 #4).
 *
 * Convierten filas de facturas, notas de crédito y facturas de proveedor en
 * "embarques sintéticos" + conceptos de venta/costo.
 *
 * EERR-TC (v13.823.246): la precedencia del tipo de cambio es
 * TC del documento fiscal → TC del embarque → TC del DOF. El CFDI es el que se
 * timbró ante el SAT, así que su TC manda sobre el TC operativo del booking;
 * con el orden anterior el EERR no cuadraba contra Facturación ni CxC.
 *
 * EERR-MODO (v13.823.246): una fila sin embarque vinculado ya no se asume
 * "Marítimo" — cae en "Otros" para no inflar una columna de modo con importes
 * cuyo modo real es desconocido.
 */
import type { ResolverTc } from "./estadoResultadosTc";
import { fechaFiscalFactura } from "../domain/fechaFiscalFactura";
import { baseNcProveedor } from "@/lib/financial/baseNcProveedor";
import { NotaCreditoSinDesgloseError } from "@/lib/financial/baseNotaCredito";
import type {
  EmbarqueER,
  ConceptoVentaER,
  ConceptoCostoER,
} from "@/features/profit/domain/estadoResultados";
import type {
  FacturaRow,
  ClasificacionGastoProveedor,
  NotaCreditoRow,
  ProveedorFacturaRow,
  ProveedorNotaCreditoRow,
} from "@/lib/mappers/estadoResultadosRows";

/** Modo usado cuando la fila no tiene embarque vinculado (modo desconocido). */
const MODO_DESCONOCIDO = "Otros";

export interface VentasBucket {
  embarques: EmbarqueER[];
  ventas: ConceptoVentaER[];
}

export interface CostosBucket {
  notasSinBase?: string[];
  embarques: EmbarqueER[];
  costos: ConceptoCostoER[];
  gastosOperativos?: ConceptoCostoER[];
}

export function esGastoOperativoProveedor(pf: ClasificacionGastoProveedor): boolean {
  if (pf.proveedor_categoria === "GastoOperativo") return true;
  if (pf.categoria_tipo_contable === "Administracion") return true;
  const nombre = (pf.categoria_nombre ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
  return nombre === "administracion";
}

function categoriaGastoOperativo(factura: ClasificacionGastoProveedor): string {
  return factura.categoria_nombre?.trim() || "Gastos de administración";
}

export function ingresosDeFacturas(
  facturas: FacturaRow[],
  embPorExp: Map<string, EmbarqueER>,
  out: VentasBucket,
  tc: ResolverTc,
): void {
  for (const f of facturas) {
    const emb = f.expediente ? embPorExp.get(f.expediente) : undefined;
    const id = `fact-${f.id}`;
    const tipos = tc(fechaFiscalFactura(f), f.moneda, f.tipo_cambio, emb);
    out.embarques.push({
      id,
      modo: emb?.modo ?? MODO_DESCONOCIDO,
      tipo_cambio_usd: tipos.usd,
      tipo_cambio_eur: tipos.eur,
    });
    out.ventas.push({
      embarque_id: id,
      descripcion: "Facturación",
      // BL-06: base SIN IVA, alineada con la fuente por conceptos
      // (`conceptos_venta.total` no incluye IVA). Antes se usaba `f.total`
      // (con IVA) e inflaba ingresos ~16%.
      total: Number(f.subtotal),
      moneda: String(f.moneda),
    });
  }
}

export function ingresosDeNotas(
  ncs: NotaCreditoRow[],
  out: VentasBucket,
  tc: ResolverTc,
  /**
   * BL-8: modo real del embarque de la factura padre (`factura_id` → modo).
   * Antes toda NC se contaba como "Marítimo" y desviaba el EERR por modo.
   */
  embarquePorFactura: ReadonlyMap<string, EmbarqueER> = new Map(),
): void {
  const invalidas = ncs
    .filter((nc) => nc.subtotal === null || !Number.isFinite(nc.subtotal))
    .map(({ id, folio }) => ({ id, folio }));
  if (invalidas.length) throw new NotaCreditoSinDesgloseError(invalidas);
  for (const [indice, nc] of ncs.entries()) {
    const id = `nc-${nc.factura_id}-${indice}`;
    const tipos = tc(nc.fecha_emision, nc.moneda, nc.tipo_cambio, embarquePorFactura.get(nc.factura_id));
    out.embarques.push({
      id,
      modo: embarquePorFactura.get(nc.factura_id)?.modo ?? MODO_DESCONOCIDO,
      tipo_cambio_usd: tipos.usd,
      tipo_cambio_eur: tipos.eur,
    });
    out.ventas.push({
      embarque_id: id,
      descripcion: "Notas de crédito",
      total: -Math.abs(Number(nc.subtotal)),
      moneda: String(nc.moneda),
    });
  }
}

export function costosDeProveedorFacturas(
  pfacts: ProveedorFacturaRow[],
  embPorId: ReadonlyMap<string, EmbarqueER>,
  out: CostosBucket,
  tc: ResolverTc,
): void {
  for (const pf of pfacts) {
    const emb = pf.embarque_id ? embPorId.get(pf.embarque_id) : undefined;
    const id = `pf-${pf.id}`;
    const tipos = tc(pf.fecha_emision, pf.moneda, pf.tipo_cambio_usd, emb);
    out.embarques.push({
      id,
      modo: emb?.modo ?? MODO_DESCONOCIDO,
      tipo_cambio_usd: tipos.usd,
      tipo_cambio_eur: tipos.eur,
    });
    const esGastoOp = esGastoOperativoProveedor(pf) && Boolean(out.gastosOperativos);
    const destino = esGastoOp ? out.gastosOperativos! : out.costos;
    destino.push({
      embarque_id: id,
      concepto: esGastoOp ? categoriaGastoOperativo(pf) : "Facturas de proveedor",
      // BL-06: base SIN IVA (el IVA acreditable no es costo operativo).
      monto: Number(pf.subtotal),
      moneda: String(pf.moneda),
    });
  }
}

/**
 * Restar la base fiscal de la nota en la sección de su factura, aunque
 * la factura de origen corresponda a otro mes.
 */
export function costosDeNotasProveedor(
  ncs: ProveedorNotaCreditoRow[],
  embPorId: ReadonlyMap<string, EmbarqueER>,
  origenes: {
    embarquesPorFactura: ReadonlyMap<string, string>;
    facturasDelMes?: readonly ProveedorFacturaRow[];
  },
  out: CostosBucket,
  tc: ResolverTc,
): void {
  const clasificacionPorId = new Map(origenes.facturasDelMes?.map((factura) => [factura.id, factura]));
  for (const nc of ncs) {
    const subtotal = baseNcProveedor(nc.subtotal);
    if (subtotal === null) {
      (out.notasSinBase ??= []).push(nc.id);
      continue;
    }
    const embId = origenes.embarquesPorFactura.get(nc.proveedor_factura_id);
    const emb = embId ? embPorId.get(embId) : undefined;
    const id = `pnc-${nc.id}`;
    const tipos = tc(nc.fecha, nc.moneda, nc.tipo_cambio, emb);
    out.embarques.push({
      id,
      modo: emb?.modo ?? MODO_DESCONOCIDO,
      tipo_cambio_usd: tipos.usd,
      tipo_cambio_eur: tipos.eur,
    });
    const clasificacion = nc.clasificacionOrigen ?? clasificacionPorId.get(nc.proveedor_factura_id);
    const esGastoOp = !!clasificacion && esGastoOperativoProveedor(clasificacion);
    const destino = esGastoOp && out.gastosOperativos ? out.gastosOperativos : out.costos;
    destino.push({
      embarque_id: id,
      concepto: esGastoOp && clasificacion ? categoriaGastoOperativo(clasificacion) : "Notas de crédito de proveedor",
      monto: -subtotal,
      moneda: String(nc.moneda),
    });
  }
}
