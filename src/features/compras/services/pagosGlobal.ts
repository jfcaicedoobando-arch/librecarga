import { AJUSTE_NO_MONETARIO, APLICACION_ANTICIPO } from "../ajustePagoCopy";
/**
 * Listado global de pagos a proveedor (Ola E — /compras/pagos).
 *
 * Devuelve pagos con datos del proveedor y de la factura asociada,
 * filtrables por rango de fechas, proveedor y método de pago.
 *
 * A-9/M-4 (auditoría v14): `organizationId` se aplica explícito como
 * defensa en profundidad (la impersonación de super admin es client-side)
 * y `proveedorId`/`search` se resuelven server-side antes del `.limit()`
 * para no perder resultados en silencio.
 */
import { historicoCompleto, paginaConConteo } from "./historicoCompleto";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { filtrosBusquedaFactura, RELACIONES_BUSQUEDA_FACTURA } from "./facturaSearchHelper";

export interface PagoProveedorRow {
  id: string;
  fecha_pago: string;
  monto: number;
  moneda: Tables<"pagos_proveedor">["moneda"];
  tipo_cambio_usd: number | null;
  metodo_pago: string;
  es_ajuste: boolean;
  es_anticipo_aplicado: boolean;
  referencia: string | null;
  cuenta_bancaria_id: string | null;
  proveedor_factura_id: string;
  factura_folio_interno: string | null;
  factura_folio_proveedor: string | null;
  factura_total: number | null;
  proveedor_id: string | null;
  proveedor_nombre: string | null;
}

export interface ListarPagosFiltros {
  desde?: string;
  hasta?: string;
  proveedorId?: string;
  metodoPago?: string;
  moneda?: PagoProveedorRow["moneda"];
  search?: string;
}

/** P2-9: tamaño de página al recorrer el histórico completo (sin tope silencioso). */
const CHUNK = 1000;

export interface PaginaPagos {
  rows: PagoProveedorRow[];
  count: number;
}

/**
 * P2-9 (v13.821.7): una sola página con `count` exacto. Antes se pedía todo
 * con el tope duro de PostgREST y se lanzaba error al truncar; ahora se pagina de verdad.
 */
export async function listarPagosProveedorGlobalPagina(
  filtros: ListarPagosFiltros = {},
  organizationId?: string | null,
  range: { from: number; to: number } = { from: 0, to: CHUNK - 1 },
): Promise<PaginaPagos> {
  const busqueda = filtros.search?.trim();
  let q = supabase
    .from("pagos_proveedor")
    .select(
      `
      id, fecha_pago, monto, moneda, tipo_cambio_usd, metodo_pago, referencia,
      es_ajuste, es_anticipo_aplicado, cuenta_bancaria_id, proveedor_factura_id,
      proveedor_facturas!inner(
        folio_interno, folio_proveedor, total, proveedor_id,
        proveedores(nombre)
      )${busqueda ? RELACIONES_BUSQUEDA_FACTURA : ""}
      `,
      { count: "exact" },
    )
    .is("deleted_at", null)
    .order("fecha_pago", { ascending: false })
    .order("id")
    .range(range.from, range.to);

  if (organizationId) q = q.eq("organization_id", organizationId);
  if (filtros.desde) q = q.gte("fecha_pago", filtros.desde);
  if (filtros.hasta) q = q.lte("fecha_pago", filtros.hasta);
  if (filtros.metodoPago === APLICACION_ANTICIPO) {
    q = q.eq("es_anticipo_aplicado", true);
  } else if (filtros.metodoPago) {
    const ajuste = filtros.metodoPago === AJUSTE_NO_MONETARIO;
    q = q.eq("es_anticipo_aplicado", false).eq("es_ajuste", ajuste);
    if (!ajuste) q = q.eq("metodo_pago", filtros.metodoPago);
  }
  if (filtros.moneda) q = q.eq("moneda", filtros.moneda);
  // Filtro por embebido: PostgREST soporta columnas de un `!inner` embebido
  // directamente como filtro de igualdad de la tabla raíz.
  if (filtros.proveedorId) q = q.eq("proveedor_facturas.proveedor_id", filtros.proveedorId);

  if (busqueda) {
    const condiciones = filtrosBusquedaFactura(["referencia"], busqueda);
    q = q.is("por_folio.deleted_at", null)
      .or(condiciones.folios, { referencedTable: "por_folio" })
      .is("por_nombre.deleted_at", null)
      .is("por_nombre.proveedor.deleted_at", null)
      .ilike("por_nombre.proveedor.nombre", condiciones.nombre)
      .or(condiciones.operacion);
  }

  const { data, error, count } = await q;
  if (error) throw error;

  // SAFE-CAST: PostgREST devuelve la relación como objeto anidado.
  const raw = (data ?? []) as unknown as Array<{
    id: string;
    fecha_pago: string;
    monto: string | number;
    moneda: PagoProveedorRow["moneda"];
    tipo_cambio_usd: string | number | null;
    metodo_pago: string;
    es_ajuste: boolean | null;
    es_anticipo_aplicado: boolean;
    referencia: string | null;
    cuenta_bancaria_id: string | null;
    proveedor_factura_id: string;
    proveedor_facturas: {
      folio_interno: string | null;
      folio_proveedor: string | null;
      total: string | number | null;
      proveedor_id: string | null;
      proveedores: { nombre: string | null } | null;
    } | null;
  }>;

  const rows: PagoProveedorRow[] = raw.map((r) => ({
    id: r.id,
    fecha_pago: r.fecha_pago,
    monto: Number(r.monto ?? 0),
    moneda: r.moneda,
    tipo_cambio_usd: r.tipo_cambio_usd == null ? null : Number(r.tipo_cambio_usd),
    metodo_pago: r.metodo_pago,
    es_ajuste: r.es_ajuste === true,
    es_anticipo_aplicado: r.es_anticipo_aplicado === true,
    referencia: r.referencia,
    cuenta_bancaria_id: r.cuenta_bancaria_id,
    proveedor_factura_id: r.proveedor_factura_id,
    factura_folio_interno: r.proveedor_facturas?.folio_interno ?? null,
    factura_folio_proveedor: r.proveedor_facturas?.folio_proveedor ?? null,
    factura_total: r.proveedor_facturas?.total == null
      ? null
      : Number(r.proveedor_facturas.total),
    proveedor_id: r.proveedor_facturas?.proveedor_id ?? null,
    proveedor_nombre: r.proveedor_facturas?.proveedores?.nombre ?? null,
  }));

  return paginaConConteo(rows, count);
}

/**
 * Recorre todas las páginas para KPIs y CSV.
 * Mantiene la firma histórica: devuelve el arreglo completo.
 */
export async function listarPagosProveedorGlobal(
  filtros: ListarPagosFiltros = {},
  organizationId?: string | null,
): Promise<PagoProveedorRow[]> {
  return historicoCompleto((range) => listarPagosProveedorGlobalPagina(filtros, organizationId, range), CHUNK);
}
