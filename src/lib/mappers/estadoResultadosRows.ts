/**
 * Mappers de filas crudas de Supabase → tipos de dominio para el
 * Estado de Resultados Devengado. Centraliza los casts de boundary
 * (categoría MEDIUM por política de cast-audit, aceptable sólo en
 * `lib/mappers/*`) para que `services/estadoResultadosDevengado.ts`
 * quede libre de `as Tables<X>` / `as X[]`.
 */
import { baseNcProveedor, valuacionNcProveedor } from "@/lib/financial/baseNcProveedor";
import { num, str } from "./_helpers";
import { baseNotaCreditoSinImpuestos } from "@/lib/financial/baseNotaCredito";
import type { EmbarqueER } from "@/features/profit/domain/estadoResultados";

export interface FacturaRow {
  id: string;
  expediente: string | null;
  /** BL-06: base sin IVA para el EERR devengado (total incluye IVA). */
  subtotal: number;
  moneda: string;
  fecha_emision: string;
  /** EERR-FISCAL: fecha real de certificación ante el SAT (puede caer en otro mes). */
  timbrado_en: string | null;
  tipo_cambio: number | null;
}


export interface NotaCreditoRow {
  id: string;
  folio: string | null;
  monto: number;
  /** Base del desglose; null si no permite un reporte homogéneo sin impuestos. */
  subtotal: number | null;
  moneda: string;
  factura_id: string;
  /** BL-10: fecha de negocio inmutable (DATE) para ubicar la NC en el mes;
   *  `updated_at` movía el reconocimiento retroactivamente con cualquier UPDATE. */
  fecha_emision: string;
  /** Ola 9 · M6: TC propio de la NC para no revaluar con el TC del mes. */
  tipo_cambio: number | null;
}

export interface ClasificacionGastoProveedor {
  proveedor_categoria?: string | null;
  categoria_nombre?: string | null;
  categoria_tipo_contable?: string | null;
}

export interface ProveedorFacturaRow extends ClasificacionGastoProveedor {
  id: string;
  embarque_id: string | null;
  /** BL-06: base sin IVA para el EERR devengado (total incluye IVA). */
  subtotal: number;
  moneda: string;
  fecha_emision: string;
  tipo_cambio_usd: number | null;
  categoria_presupuesto_id?: string | null;
}

/** Nota aplicada que revierte la sección contable de la factura de origen. */
export interface ProveedorNotaCreditoRow {
  subtotal: number | null;
  id: string;
  proveedor_factura_id: string;
  monto: number;
  moneda: string;
  /** `proveedor_notas_credito.fecha` (DATE de negocio). */
  fecha: string;
  tipo_cambio: number | null;
  clasificacionOrigen?: ClasificacionGastoProveedor;
}


type RawRow = Record<string, unknown>;

const nullableNum = (v: unknown): number | null =>
  v === null || v === undefined ? null : num(v);

const nullableStr = (v: unknown): string | null =>
  v === null || v === undefined ? null : str(v);

export function mapFacturaRows(data: unknown): FacturaRow[] {
  return ((data ?? []) as RawRow[]).map((r) => ({
    id: str(r.id),
    expediente: nullableStr(r.expediente),
    subtotal: num(r.subtotal),
    moneda: str(r.moneda),
    fecha_emision: str(r.fecha_emision),
    timbrado_en: nullableStr(r.timbrado_en),

    tipo_cambio: nullableNum(r.tipo_cambio),
  }));
}

export function mapNotaCreditoRows(data: unknown): NotaCreditoRow[] {
  return ((data ?? []) as RawRow[]).map((r) => ({
    id: str(r.id),
    folio: nullableStr(r.folio),
    monto: num(r.monto),
    subtotal: baseNotaCreditoSinImpuestos(r.conceptos),
    moneda: str(r.moneda),
    factura_id: str(r.factura_id),
    fecha_emision: str(r.fecha_emision),
    tipo_cambio: r.tipo_cambio == null ? null : num(r.tipo_cambio),
  }));
}

function clasificacionGastoProveedor(factura: RawRow): ClasificacionGastoProveedor {
  const proveedor = factura.proveedores as RawRow | null | undefined;
  const categoria = factura.presupuesto_categorias as RawRow | null | undefined;
  return {
    proveedor_categoria: nullableStr(proveedor?.categoria),
    categoria_nombre: nullableStr(categoria?.nombre),
    categoria_tipo_contable: nullableStr(categoria?.tipo_contable),
  };
}

export function mapProveedorFacturaRows(data: unknown): ProveedorFacturaRow[] {
  return ((data ?? []) as RawRow[]).map((r) => ({
    id: str(r.id),
    embarque_id: nullableStr(r.embarque_id),
    subtotal: num(r.subtotal),
    moneda: str(r.moneda),
    fecha_emision: str(r.fecha_emision),
    tipo_cambio_usd: nullableNum(r.tipo_cambio_usd),
    categoria_presupuesto_id: nullableStr(r.categoria_presupuesto_id),
    ...clasificacionGastoProveedor(r),
  }));
}

export function mapEmbarqueERRows(data: unknown): EmbarqueER[] {
  return ((data ?? []) as RawRow[]).map((r) => ({
    id: str(r.id),
    modo: str(r.modo),
    tipo_cambio_usd: nullableNum(r.tipo_cambio_usd),
    tipo_cambio_eur: nullableNum(r.tipo_cambio_eur),
  }));
}

export function mapEmbarqueERConExpediente(
  data: unknown,
): Array<EmbarqueER & { expediente: string | null }> {
  return ((data ?? []) as RawRow[]).map((r) => ({
    id: str(r.id),
    modo: str(r.modo),
    tipo_cambio_usd: nullableNum(r.tipo_cambio_usd),
    tipo_cambio_eur: nullableNum(r.tipo_cambio_eur),
    expediente: nullableStr(r.expediente),
  }));
}

export function mapProveedorNotaCreditoRows(data: unknown): ProveedorNotaCreditoRow[] {
  return ((data ?? []) as RawRow[]).map((r) => {
    const origen = r.proveedor_facturas as RawRow | null | undefined;
    return {
      id: str(r.id),
      proveedor_factura_id: str(r.proveedor_factura_id),
      subtotal: baseNcProveedor(r.subtotal),
      monto: num(r.monto),
      moneda: str(r.moneda),
      fecha: str(r.fecha),
      tipo_cambio: valuacionNcProveedor(r, origen ?? {}),
      ...(origen && { clasificacionOrigen: clasificacionGastoProveedor(origen) }),
    };
  });
}
