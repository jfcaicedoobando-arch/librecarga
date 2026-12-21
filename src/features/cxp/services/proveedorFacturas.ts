/**
 * Services CxP — Cuentas por Pagar a proveedores.
 *
 * Lista facturas de proveedor con saldo calculado (vía v_proveedor_facturas_saldo),
 * KPIs (por pagar / vencido / por vencer 7d) y CRUD básico.
 *
 * Lógica pura (clasificación, mapeo, filtros cliente) en `./proveedorFacturas.helpers`.
 */
import { supabase } from "@/integrations/supabase/client";
import { orIlike } from "@/lib/search/ilike";
import {
  PROVEEDOR_FACTURAS_SELECT,
  mapJoinedRow,
  aplicarFiltrosCliente,
  type Joined,
} from "./proveedorFacturas.helpers";
import type { FacturaCxP, FetchCxPFiltros } from "./proveedorFacturas.types";
import { fetchSaldosProveedorFacturas } from "./saldosProveedorFactura";
import { todayLocalISO } from "@/lib/date/today";
import { aplicarCursor, conAbortSignal, leerPaginasPorClave } from "@/lib/supabase/paginadoPorClave";

export type {
  ProveedorFacturaRow,
  EstatusCxP,
  FacturaCxP,
  FetchCxPFiltros,
} from "./proveedorFacturas.types";



/**
 * Tamaño de lote de lectura. NO es un cap: `fetchFacturasCxP` pide lotes
 * por clave hasta uno incompleto. Las peticiones no comparten un snapshot.
 */
const CXP_BATCH_SIZE = 1000;

/**
 * v13.501.0 — Antes se excluían las canceladas SIEMPRE, así que el filtro
 * "Cancelada" del panel no devolvía nada y buscar su folio (p.ej. FP-000042)
 * no encontraba una factura que sí existe. Se ocultan sólo en la vista por
 * defecto: al filtrar por "Cancelada" o al buscar texto, sí aparecen.
 */
export function incluirCanceladasCxP(filtros: FetchCxPFiltros): boolean {
  return filtros.estatus === "Cancelada" || Boolean(filtros.search?.trim());
}

interface QueryFiltrable<Q> {
  eq(col: string, val: string): Q;
  neq(col: string, val: string): Q;
  gte(col: string, val: string): Q;
  lte(col: string, val: string): Q;
  or(expr: string): Q;
}

/** Aplica al servidor los filtros que Postgres puede resolver. */
function aplicarFiltrosServidor<Q extends QueryFiltrable<Q>>(q: Q, filtros: FetchCxPFiltros): Q {
  let out = q;
  if (!incluirCanceladasCxP(filtros)) out = out.neq("estado", "Cancelada");
  if (filtros.proveedor_id && filtros.proveedor_id !== "todos") {
    out = out.eq("proveedor_id", filtros.proveedor_id);
  }
  if (filtros.categoria_presupuesto_id && filtros.categoria_presupuesto_id !== "todas") {
    out = out.eq("categoria_presupuesto_id", filtros.categoria_presupuesto_id);
  }
  if (filtros.moneda && filtros.moneda !== "todas") out = out.eq("moneda", filtros.moneda);
  // `estado_aprobacion` es columna directa: filtrarla en servidor no altera la
  // semántica de `aplicarFiltrosCliente` y reduce filas transferidas.
  if (filtros.aprobacion && filtros.aprobacion !== "todos") {
    out = out.eq("estado_aprobacion", filtros.aprobacion);
  }
  if (filtros.fecha_desde) out = out.gte("fecha_emision", filtros.fecha_desde);
  if (filtros.fecha_hasta) out = out.lte("fecha_emision", filtros.fecha_hasta);
  if (filtros.search) {
    out = out.or(orIlike(["folio_interno", "folio_proveedor", "proveedor_nombre"], filtros.search));
  }
  return out;
}

/**
 * Lee TODAS las facturas que cumplen los filtros resolubles por servidor.
 *
 * Antes esta función pedía un solo `.range()` de 200 filas y luego aplicaba
 * los filtros derivados (estatus/origen) en memoria: las facturas posteriores
 * a la 200 nunca se veían, un filtro cuya única coincidencia estaba después
 * decía "sin resultados" y los KPIs salían incompletos. La lectura por ID
 * inmutable evita desplazar páginas por altas/bajas anteriores al cursor.
 * El orden de presentación por vencimiento se aplica al terminar la lectura.
 */
async function leerTodosLosLotes(filtros: FetchCxPFiltros, signal?: AbortSignal): Promise<Joined[]> {
  return leerPaginasPorClave<Joined>("cxp.facturas", async (despues, lote) => {
    const base = supabase
      .from("proveedor_facturas")
      .select(PROVEEDOR_FACTURAS_SELECT)
      .is("deleted_at", null)
      .order("id", { ascending: true })
      .limit(lote);

    const { data, error } = await conAbortSignal(aplicarCursor(aplicarFiltrosServidor(base, filtros), ["id"], despues), signal);
    // El error de cualquier lote se propaga: nunca devolvemos un resultado
    // parcial como si fuera completo.
    return { data, error };
  }, (fila) => [fila.id], { lote: CXP_BATCH_SIZE, capDuro: Infinity, signal });
}

export async function fetchFacturasCxP(filtros: FetchCxPFiltros = {}, hoyIso = todayLocalISO(), signal?: AbortSignal): Promise<FacturaCxP[]> {
  const crudas = await leerTodosLosLotes(filtros, signal);
  crudas.sort((a, b) => (a.fecha_vencimiento ?? "\uffff").localeCompare(b.fecha_vencimiento ?? "\uffff") || a.id.localeCompare(b.id));
  // N1: el saldo (pagos + notas de crédito convertidas a la moneda de la
  // factura) lo calcula el servidor; aquí sólo se mapea.
  const saldos = await fetchSaldosProveedorFacturas(crudas.map((r) => r.id), signal);
  // Corte capturado antes del I/O: todos los lotes y sus filtros usan el mismo día.
  const rows = crudas.map((r) => mapJoinedRow(r, saldos.get(r.id), hoyIso));
  // Los filtros derivados (estatus/origen) se aplican sobre el conjunto
  // completo, no sobre el primer lote.
  return aplicarFiltrosCliente(rows, filtros);
}


/**
 * Lee una factura individual con el mismo shape `FacturaCxP` que la lista.
 * Permite que el diálogo de detalle observe datos frescos vía React Query
 * aunque la lista filtrada haya descartado la fila (p.ej. al cambiar el
 * estado_aprobacion de "pendiente" a "aprobada" bajo el filtro "Por aprobar").
 */
export async function fetchFacturaProveedor(id: string): Promise<FacturaCxP | null> {
  const { data, error } = await supabase
    .from("proveedor_facturas")
    .select(PROVEEDOR_FACTURAS_SELECT)
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const saldos = await fetchSaldosProveedorFacturas([data.id]);
  return mapJoinedRow(data, saldos.get(data.id));
}

export { calcularKPIsCxP, type KPIsCxP } from "./cxpKpis";

export {
  crearFacturaProveedor,
  existeFacturaDuplicada,
  buscarFacturaDuplicadaFolio,

  buscarFacturaPorUuidFiscalResultado,
  type BusquedaUuidFiscal,
  type FacturaExistentePorUuid,

  softDeleteFacturaProveedor,
  type CrearFacturaProveedorInput,
} from "./proveedorFacturas.crud";
