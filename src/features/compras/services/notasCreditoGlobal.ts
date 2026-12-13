/**
 * Listado global de notas de crédito de proveedor (Ola E — /compras/notas-credito).
 *
 * A-9/M-4 (auditoría v14): `organizationId` se aplica explícito como
 * defensa en profundidad y `proveedorId`/`search` se resuelven server-side
 * antes del `.limit()` para no perder resultados en silencio.
 */
import { historicoCompleto, paginaConConteo } from "./historicoCompleto";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { filtrosBusquedaFactura, RELACIONES_BUSQUEDA_FACTURA } from "./facturaSearchHelper";
import { equivalenteNotaCredito, type ContextoFacturaNotaCredito } from "@/lib/financial/notaCreditoEquivalente";

export interface NotaCreditoRow {
  id: string;
  folio_nc: string | null;
  fecha: string;
  monto: number;
  tipo_cambio: number | null;
  factura_moneda: string | null;
  factura_tipo_cambio: number | null;
  monto_en_moneda_factura: number | null;
  moneda: Tables<"proveedor_notas_credito">["moneda"];
  motivo: Tables<"proveedor_notas_credito">["motivo"];
  estado: Tables<"proveedor_notas_credito">["estado"];
  descripcion: string | null;
  proveedor_factura_id: string;
  factura_folio_interno: string | null;
  factura_folio_proveedor: string | null;
  proveedor_id: string | null;
  proveedor_nombre: string | null;
}

export interface ListarNotasFiltros {
  desde?: string;
  hasta?: string;
  proveedorId?: string;
  estado?: NotaCreditoRow["estado"];
  moneda?: NotaCreditoRow["moneda"];
  search?: string;
}

/** P2-9: página al recorrer el histórico completo (sin tope silencioso). */
const CHUNK = 1000;

export interface PaginaNotasCredito {
  rows: NotaCreditoRow[];
  count: number;
}

function mapMonedas(
  nota: { monto: number; moneda: string; tipo_cambio: number | null },
  factura: ContextoFacturaNotaCredito | null,
) {
  return {
    tipo_cambio: nota.tipo_cambio == null ? null : Number(nota.tipo_cambio),
    factura_moneda: factura?.moneda ?? null,
    factura_tipo_cambio: factura?.tipo_cambio_usd == null ? null : Number(factura.tipo_cambio_usd),
    monto_en_moneda_factura: equivalenteNotaCredito(nota, factura),
  };
}

/** P2-9 (v13.821.7): página real con `count` exacto en vez del tope duro de PostgREST. */
export async function listarNotasCreditoGlobalPagina(
  filtros: ListarNotasFiltros = {},
  organizationId?: string | null,
  range: { from: number; to: number } = { from: 0, to: CHUNK - 1 },
): Promise<PaginaNotasCredito> {
  const busqueda = filtros.search?.trim();
  let q = supabase
    .from("proveedor_notas_credito")
    .select(
      `
      id, folio_nc, fecha, monto, moneda, tipo_cambio, motivo, estado, descripcion,
      proveedor_factura_id,
      proveedor_facturas!inner(
        folio_interno, folio_proveedor, proveedor_id, moneda, tipo_cambio_usd,
        proveedores(nombre)
      )${busqueda ? RELACIONES_BUSQUEDA_FACTURA : ""}
      `,
      { count: "exact" },
    )
    .is("deleted_at", null)
    .order("fecha", { ascending: false })
    .order("id")
    .range(range.from, range.to);

  if (organizationId) q = q.eq("organization_id", organizationId);
  if (filtros.desde) q = q.gte("fecha", filtros.desde);
  if (filtros.hasta) q = q.lte("fecha", filtros.hasta);
  if (filtros.estado) q = q.eq("estado", filtros.estado);
  if (filtros.moneda) q = q.eq("moneda", filtros.moneda);
  if (filtros.proveedorId) q = q.eq("proveedor_facturas.proveedor_id", filtros.proveedorId);

  if (busqueda) {
    const condiciones = filtrosBusquedaFactura(["folio_nc", "descripcion"], busqueda);
    q = q.is("por_folio.deleted_at", null)
      .or(condiciones.folios, { referencedTable: "por_folio" })
      .is("por_nombre.deleted_at", null)
      .is("por_nombre.proveedor.deleted_at", null)
      .ilike("por_nombre.proveedor.nombre", condiciones.nombre)
      .or(condiciones.operacion);
  }

  const { data, error, count } = await q;
  if (error) throw error;

  // SAFE-CAST: relación anidada.
  const raw = (data ?? []) as unknown as Array<{
    id: string;
    folio_nc: string | null;
    fecha: string;
    monto: string | number;
    tipo_cambio: number | null;
    moneda: NotaCreditoRow["moneda"];
    motivo: NotaCreditoRow["motivo"];
    estado: NotaCreditoRow["estado"];
    descripcion: string | null;
    proveedor_factura_id: string;
    proveedor_facturas: {
      folio_interno: string | null;
      folio_proveedor: string | null;
      proveedor_id: string | null;
      moneda: string;
      tipo_cambio_usd: number | null;
      proveedores: { nombre: string | null } | null;
    } | null;
  }>;

  const rows: NotaCreditoRow[] = raw.map((r) => ({
    id: r.id,
    folio_nc: r.folio_nc,
    fecha: r.fecha,
    monto: Number(r.monto ?? 0),
    ...mapMonedas(
      { monto: Number(r.monto ?? 0), moneda: r.moneda, tipo_cambio: r.tipo_cambio },
      r.proveedor_facturas,
    ),
    moneda: r.moneda,
    motivo: r.motivo,
    estado: r.estado,
    descripcion: r.descripcion,
    proveedor_factura_id: r.proveedor_factura_id,
    factura_folio_interno: r.proveedor_facturas?.folio_interno ?? null,
    factura_folio_proveedor: r.proveedor_facturas?.folio_proveedor ?? null,
    proveedor_id: r.proveedor_facturas?.proveedor_id ?? null,
    proveedor_nombre: r.proveedor_facturas?.proveedores?.nombre ?? null,
  }));

  return paginaConConteo(rows, count);
}

/** Recorre todas las páginas para KPIs y exportación CSV. */
export async function listarNotasCreditoGlobal(
  filtros: ListarNotasFiltros = {},
  organizationId?: string | null,
): Promise<NotaCreditoRow[]> {
  return historicoCompleto((range) => listarNotasCreditoGlobalPagina(filtros, organizationId, range), CHUNK);
}
