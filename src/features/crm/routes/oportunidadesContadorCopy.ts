/**
 * Copy de contadores de /crm/oportunidades con singular/plural mexicano.
 */
import { formatCurrencyCompact } from "@/lib/formatters";

/** "1 de 1 oportunidad" · "2 de 5 oportunidades" · "0 de 0 oportunidades" */
export function copiaContadorOportunidades(mostradas: number, total: number): string {
  return `${mostradas} de ${total} ${total === 1 ? "oportunidad" : "oportunidades"}`;
}

/** "1 oportunidad abierta" · "3 oportunidades abiertas" · "0 oportunidades abiertas" */
export function copiaOportunidadesAbiertas(cantidad: number): string {
  return cantidad === 1 ? "1 oportunidad abierta" : `${cantidad} oportunidades abiertas`;
}

/** El resumen del tablero incluye todas las tarjetas que cumplen los filtros. */
export function copiaOportunidadesVisibles(cantidad: number): string {
  return cantidad === 1 ? "1 oportunidad visible" : `${cantidad} oportunidades visibles`;
}

export function nombreClienteEnOps(
  ops: Array<{ cliente_id?: string | null; cliente_nombre?: string | null }>,
  clienteId: string | null,
): string | null {
  if (!clienteId) return null;
  return ops.find((o) => o.cliente_id === clienteId)?.cliente_nombre ?? null;
}

export function buildContextoOportunidades(
  actualizando: boolean,
  visibles: number,
  total: number,
  clienteIdFiltro: string | null,
  pipelineMxn: { mxn: number; estimado: boolean; cargandoTc?: boolean },
): string {
  if (actualizando) return "Actualizando oportunidades para los filtros seleccionados…";
  const filtro = clienteIdFiltro ? " (filtradas por cliente)" : "";
  if (pipelineMxn.cargandoTc) return `${copiaContadorOportunidades(visibles, total)}${filtro} · calculando total…`;
  const tc = pipelineMxn.estimado ? " (T/C estimado)" : "";
  return `${copiaContadorOportunidades(visibles, total)}${filtro} · total visible ${formatCurrencyCompact(pipelineMxn.mxn, "MXN")}${tc}`;
}
