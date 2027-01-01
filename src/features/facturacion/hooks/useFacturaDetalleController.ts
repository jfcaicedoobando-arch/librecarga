/**
 * Controller del route `FacturaDetalle`: agrupa data-fetching + derivación
 * de flags/estados. Extraído para respetar el límite Power of 10
 * (≤200 líneas por archivo).
 */
import { useAcuseCancelacion } from "./useAcuseCancelacion";
import { useDescargarCfdi } from "./useDescargarCfdi";
import { useConceptosFactura } from "./useConceptosFactura";
import { useEliminarBorradorFactura } from "./useEliminarBorradorFactura";
import { useTimbrarRep } from "./useTimbrarRep";
import { useFactura, usePagosFactura } from ".";
import { useNotasCreditoAplicadas, useSaldoFacturaServidor } from "./useSaldoFactura";
import { calcularSaldoFactura, esPagoAnulado } from "@/lib/financial/saldoFactura";
import { deriveFacturaFlags } from "@/features/facturacion/domain/facturaFlags";
import { usePermissions } from "@/hooks/shared";

function usePermisosFactura() {
  const { canEdit, canRegistrarCobro, canEmitirFactura, role } = usePermissions();
  const puedeRevisarRep = canEmitirFactura || role === "ejecutivo_cobranza";
  return { canEdit, canRegistrarCobro, canEmitirFactura, puedeRevisarRep };
}

export function useFacturaDetalleController(id: string | undefined) {
  const { canEdit, canRegistrarCobro, canEmitirFactura, puedeRevisarRep } = usePermisosFactura();
  const { data: factura, isLoading, error, refetch } = useFactura(id);
  const acuse = useAcuseCancelacion(factura);
  const pagosQuery = usePagosFactura(id);
  const { data: pagos = [] } = pagosQuery;
  // P1: notas de crédito aplicadas — MISMA fuente/canon que `FacturaPagosSection`
  // (`@/lib/financial/saldoFactura`), para no mezclar dos saldos distintos en la
  // misma pantalla. Ambas lecturas comparten moneda con la factura.
  const notasQuery = useNotasCreditoAplicadas(id);
  const { data: notasAplicadas = [] } = notasQuery;
  const saldoServidorQuery = useSaldoFacturaServidor(id);
  // P1: un error de lectura de pagos o NC NO debe degradarse a "saldo cero"
  // (habilitaría cobros/NC duplicados). Se expone el error para bloquear
  // acciones y ofrecer reintento en la UI.
  const saldoError = pagosQuery.isError || notasQuery.isError || saldoServidorQuery.isError;
  const saldoCargando = pagosQuery.isLoading || notasQuery.isLoading || saldoServidorQuery.isLoading;
  const refetchSaldo = () => {
    void pagosQuery.refetch();
    void notasQuery.refetch();
    void saldoServidorQuery.refetch();
  };
  const { saldo, pagado: totalPagado } = calcularSaldoFactura(
    Number(factura?.total ?? 0), pagos, notasAplicadas, factura?.estado, saldoServidorQuery.data,
  );
  const timbrables = pagos.filter((p) =>
    !pagosQuery.isFetching && (p.estado_rep === "Pendiente" || p.estado_rep === "Error")
    && !p.facturapi_rep_id?.startsWith("PENDING:"),
  );
  const pagoRepPendiente = timbrables[0];
  const pagosRepPendientes = timbrables.length;
  const flags = deriveFacturaFlags(factura, canEdit, {
    saldo, pagosRegistrados: pagos.length, pagosActivos: pagos.filter((p) => !esPagoAnulado(p)).length, pagosRepPendientes, saldoError: saldoError || saldoCargando,
  }, canRegistrarCobro);
  const handleDownload = useDescargarCfdi(factura?.id);
  const { eliminar, isPending: eliminando } = useEliminarBorradorFactura();
  const { data: conceptosVivos = [] } = useConceptosFactura(factura?.id);
  const timbrarRep = useTimbrarRep(factura?.id);

  return {
    canEdit, puedeEmitir: canEmitirFactura, factura, isLoading: isLoading || saldoCargando, error, refetch, acuse, flags,
    puedeRevisarRep,
    pagoRepPendiente, handleDownload, eliminar, eliminando,
    conceptosVivos, timbrarRep, saldo, totalPagado,
    saldoError, refetchSaldo,
  };
}
