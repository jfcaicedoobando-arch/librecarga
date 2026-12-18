import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { TAMANO_PAGINA_FACTURAS } from "../services/limits";
import { useMemo } from "react";
import {
  fetchPortalEmbarques, TAMANO_PAGINA_EMBARQUES,
  fetchPortalEmbarque,
  fetchPortalEventos,
  fetchPortalDocumentos,
  fetchPortalCotizaciones,
  fetchPortalCotizacion,
  fetchPortalFacturas,
  fetchPortalFactura,
  fetchPortalPagosFactura,
  fetchPortalNotasCreditoFactura,
  fetchResumenSaldoFacturaPortal,
  fetchPortalClientUsers,
  fetchPortalClienteName,
  fetchPortalContactoNombre,
  fetchPortalOrgName,
} from "@/features/portal/services";

export function usePortalEmbarques(clienteIds: string[]) {
  const query = useInfiniteQuery({
    queryKey: queryKeys.portal.embarques(clienteIds),
    queryFn: ({ pageParam }) => fetchPortalEmbarques(clienteIds, pageParam),
    initialPageParam: 0,
    getNextPageParam: (ultima, paginas) => ultima.length === TAMANO_PAGINA_EMBARQUES ? paginas.length : undefined,
    enabled: clienteIds.length > 0,
  });
  return { ...query, data: query.data?.pages.flat() };
}

export function usePortalEmbarque(id?: string) {
  return useQuery({
    queryKey: queryKeys.portal.embarque(id ?? ""),
    queryFn: () => fetchPortalEmbarque(id!),
    enabled: !!id,
  });
}

export function usePortalEventos(embarqueId?: string) {
  return useQuery({
    queryKey: queryKeys.portal.eventos(embarqueId ?? ""),
    queryFn: () => fetchPortalEventos(embarqueId!),
    enabled: !!embarqueId,
  });
}

export function usePortalDocumentos(embarqueId?: string) {
  return useQuery({
    queryKey: queryKeys.portal.documentos(embarqueId ?? ""),
    queryFn: () => fetchPortalDocumentos(embarqueId!),
    enabled: !!embarqueId,
  });
}

export function usePortalCotizaciones(clienteIds: string[]) {
  return useQuery({
    queryKey: queryKeys.portal.cotizaciones(clienteIds),
    queryFn: () => fetchPortalCotizaciones(clienteIds),
    enabled: clienteIds.length > 0,
  });
}

export function usePortalFacturas(clienteIds: string[], busqueda = "") {
  const query = useInfiniteQuery({
    queryKey: queryKeys.portal.facturasPaginadas(clienteIds, busqueda),
    queryFn: ({ pageParam, signal }) => fetchPortalFacturas(clienteIds, pageParam, busqueda, signal),
    initialPageParam: 0,
    getNextPageParam: (filas, paginas) => filas.length > TAMANO_PAGINA_FACTURAS ? paginas.length : undefined,
    enabled: clienteIds.length > 0,
  });
  const data = useMemo(() => {
    if (!query.data) return undefined;
    const filas = query.data.pages.flatMap(p => p.slice(0, TAMANO_PAGINA_FACTURAS));
    return [...new Map(filas.map(f => [f.id, f])).values()];
  }, [query.data]);
  return { ...query, data };
}

export function usePortalFactura(id?: string) {
  return useQuery({
    queryKey: queryKeys.portal.factura(id ?? ""),
    queryFn: () => fetchPortalFactura(id!),
    enabled: !!id,
  });
}

export function usePortalPagosFactura(facturaId?: string) {
  return useQuery({
    queryKey: queryKeys.portal.pagosFactura(facturaId ?? ""),
    queryFn: () => fetchPortalPagosFactura(facturaId!),
    enabled: !!facturaId,
  });
}

// Defecto 7: el saldo viene del agregado completo en BD, nunca de las listas
// truncadas por `PORTAL_RELATED_MAX`.
export function usePortalResumenSaldoFactura(facturaId?: string) {
  return useQuery({
    queryKey: queryKeys.portal.resumenSaldoFactura(facturaId ?? ""),
    queryFn: () => fetchResumenSaldoFacturaPortal(facturaId!),
    enabled: !!facturaId,
  });
}

// B-082: las NC aplicadas se descuentan del saldo mostrado al cliente.
export function usePortalNotasCreditoFactura(facturaId?: string) {
  return useQuery({
    queryKey: queryKeys.portal.notasCreditoFactura(facturaId ?? ""),
    queryFn: () => fetchPortalNotasCreditoFactura(facturaId!),
    enabled: !!facturaId,
  });
}

export function usePortalClientUsers() {
  return useQuery({
    queryKey: queryKeys.portal.clientUsers,
    queryFn: fetchPortalClientUsers,
  });
}

export function usePortalClienteName() {
  return useQuery({
    queryKey: queryKeys.portal.clienteName,
    queryFn: fetchPortalClienteName,
  });
}

export function usePortalContactoNombre() {
  return useQuery({
    queryKey: queryKeys.portal.contactoName,
    queryFn: fetchPortalContactoNombre,
  });
}

export function usePortalOrgName() {
  return useQuery({
    queryKey: queryKeys.portal.orgName,
    queryFn: fetchPortalOrgName,
  });
}

export function usePortalCotizacion(id?: string) {
  return useQuery({
    queryKey: queryKeys.portal.cotizacion(id ?? ""),
    queryFn: () => fetchPortalCotizacion(id!),
    enabled: !!id,
  });
}
