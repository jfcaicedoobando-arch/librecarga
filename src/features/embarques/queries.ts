/**
 * Query options centralizados para el dominio **embarques**.
 *
 * Piloto de la Fase 2 del roadmap TanStack: encapsula `queryKey` + `queryFn`
 * + defaults (`staleTime`) en factories reutilizables con `useQuery`,
 * `prefetchQuery`, `ensureQueryData` y `useSuspenseQuery`.
 */
import { queryOptions } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { staleTimes } from "@/lib/query/staleTimes";
import {
  fetchEmbarquesPaginados,
  fetchEmbarqueById,
  fetchEmbarqueFull,
  fetchEmbarqueConceptosVenta,
  fetchEmbarqueConceptosCosto,
  fetchExpedientesCliente,
  fetchProveedoresForSelect,
  fetchProveedoresDelEmbarque,
  fetchCostosProveedorEmbarque,
  fetchConceptosCostoEmbarqueProveedor,
  type EmbarquesPaginadosFilters,
} from "@/features/embarques/services";

export const embarqueQueries = {
  /** Listado paginado + filtros. `placeholderData` se aplica en el hook. */
  list: (filters: EmbarquesPaginadosFilters) =>
    queryOptions({
      // SAFE-CAST: la factory acepta un DTO plano; sólo se usa como parte del queryKey.
      queryKey: queryKeys.embarques.list(filters as unknown as Record<string, unknown>),
      queryFn: ({ signal }) => fetchEmbarquesPaginados(filters, signal),
      staleTime: staleTimes.MEDIUM,
    }),

  /** Same full-detail contract for navigation and intentional hover. */
  full: (id: string) =>
    queryOptions({
      queryKey: queryKeys.embarques.full(id),
      queryFn: () => fetchEmbarqueFull(id),
      staleTime: 30_000,
    }),

  /** Detalle de embarque. */
  detail: (id: string) =>
    queryOptions({
      queryKey: queryKeys.embarques.detail(id),
      queryFn: ({ signal }) => fetchEmbarqueById(id, signal),
      staleTime: staleTimes.SHORT,
    }),

  /** Conceptos de venta del embarque. */
  conceptosVenta: (embarqueId: string) =>
    queryOptions({
      queryKey: queryKeys.embarques.conceptosVenta(embarqueId),
      queryFn: () => fetchEmbarqueConceptosVenta(embarqueId),
      staleTime: staleTimes.SHORT,
    }),

  /** Conceptos de costo del embarque. */
  conceptosCosto: (embarqueId: string) =>
    queryOptions({
      queryKey: queryKeys.embarques.conceptosCosto(embarqueId),
      queryFn: () => fetchEmbarqueConceptosCosto(embarqueId),
      staleTime: staleTimes.SHORT,
    }),

  /** Expedientes previos de un cliente (para selects en wizard). */
  expedientesCliente: (clienteId: string, organizationId?: string | null) =>
    queryOptions({
      queryKey: queryKeys.embarques.expedientesCliente(clienteId, organizationId),
      queryFn: () => fetchExpedientesCliente(clienteId),
      staleTime: staleTimes.MEDIUM,
    }),

  /** Proveedores para selects. Cambia poco. */
  proveedoresSelect: (organizationId?: string | null) =>
    queryOptions({
      queryKey: queryKeys.proveedores.selectByOrg(organizationId),
      queryFn: () => fetchProveedoresForSelect(organizationId ?? null),
      staleTime: staleTimes.LONG,
    }),

  /** Proveedores que ya aparecen en los costos del embarque. */
  proveedoresDelEmbarque: (embarqueId: string) =>
    queryOptions({
      queryKey: queryKeys.embarques.proveedoresDelEmbarque(embarqueId),
      queryFn: () => fetchProveedoresDelEmbarque(embarqueId),
      staleTime: staleTimes.SHORT,
    }),

  /** v13.503.0 — Costos vivos del embarque para un proveedor, por moneda. */
  costosProveedor: (embarqueId: string, proveedorId: string) =>
    queryOptions({
      queryKey: queryKeys.embarques.costosProveedor(embarqueId, proveedorId),
      queryFn: () => fetchCostosProveedorEmbarque(embarqueId, proveedorId),
      staleTime: staleTimes.SHORT,
    }),

  /** v13.506.0 — Conceptos pendientes del proveedor en el embarque (buzón CxP). */
  conceptosProveedorEmbarque: (embarqueId: string, proveedorId: string) =>
    queryOptions({
      queryKey: queryKeys.embarques.conceptosProveedorEmbarque(embarqueId, proveedorId),
      queryFn: () => fetchConceptosCostoEmbarqueProveedor(embarqueId, proveedorId),
      staleTime: staleTimes.SHORT,
    }),
} as const;
