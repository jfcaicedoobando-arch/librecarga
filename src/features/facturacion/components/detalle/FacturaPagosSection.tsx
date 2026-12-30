/**
 * Historial de pagos, eliminación confirmada y cancelación de REP.
 * Reusa los hooks de lectura/mutación y el cálculo compartido de saldo.
 */
import { useCallback, useState } from "react";
import { ListSkeleton } from "@/components/shared/states/ListSkeleton";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { usePagosFactura, useEliminarPagoFactura } from "@/features/facturacion/hooks";
import { useNotasCreditoAplicadas, useSaldoFacturaServidor } from "@/features/facturacion/hooks/useSaldoFactura";
import { calcularSaldoFactura, esEstadoSinSaldo } from "@/lib/financial/saldoFactura";
import { useRegistrarActividad } from "@/features/auditoria";
import { DialogPreviewCfdiPdf } from "@/features/facturacion/components/DialogPreviewCfdiPdf";
import { DialogCancelarRep } from "@/features/facturacion/components/DialogCancelarRep";
import { useCancelarRepController } from "@/features/facturacion/hooks/useCancelarRepController";
import type { PagoRow } from "./FacturaPagosTabla";
import { HistorialPagos } from "./HistorialPagos";
import { FacturaPagosHeader, ResumenPagos } from "./FacturaPagosHeader";
import { FacturaEstadoInconsistenteAlert } from "./FacturaEstadoInconsistenteAlert";
import { esEstadoInconsistente } from "./facturaEstadoInconsistente";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { Receipt } from "lucide-react";
import { SinCobrosVigentes } from "../refacturacion/TrazabilidadCobro";

interface Props {
  facturaId: string;
  facturaNumero: string;
  organizationId?: string | null;
  clienteNombre?: string;
  rfcCliente?: string | null;
  totalFactura: number;
  moneda: string;
  canEdit: boolean;
  soloLectura?: boolean;
  /** Estado actual de la factura (para detectar inconsistencias contables). */
  estadoFactura?: string;
  /** @deprecated Ahora el botón vive en `FacturaDetalleActionsBar`. */
  onRegistrarPago?: () => void;
}

function mensajeBaja(lote?: string | null) {
  return lote
    ? "Este pago pertenece a un lote. Si quedan cobros vigentes, revisa el depósito completo en Conciliación. Al eliminar el último, se retira el abono generado o se libera el depósito importado."
    : "¿Estás seguro? Esto recalculará el estado de la factura.";
}

function HistorialVacio({ facturaId, soloLectura, estadoFactura }: Pick<Props, "facturaId" | "soloLectura" | "estadoFactura">) {
  return soloLectura || estadoFactura === "Cancelada"
    ? <SinCobrosVigentes factura={facturaId} />
    : <EmptyStateInline icon={Receipt} message="Aún no se han registrado pagos para esta factura." className="py-4" />;
}

export function FacturaPagosSection({
  facturaId, facturaNumero, organizationId, clienteNombre, rfcCliente, totalFactura, moneda, canEdit, estadoFactura, soloLectura,
}: Props) {
  const pagosQuery = usePagosFactura(facturaId);
  const notasQuery = useNotasCreditoAplicadas(facturaId);
  // El saldo del servidor ya convierte las notas de crédito a la moneda de la factura.
  const saldoServidorQuery = useSaldoFacturaServidor(facturaId);
  const pagos = pagosQuery.data ?? [];
  const notasAplicadas = notasQuery.data ?? [];
  const consultasSaldo = [pagosQuery, notasQuery, saldoServidorQuery];
  const isLoading = consultasSaldo.some((consulta) => consulta?.isLoading);
  // P1 fail-closed: un error de lectura NO se degrada a "sin pagos"/saldo total.
  const lecturaFallida = consultasSaldo.some((consulta) => consulta?.isError);
  const reintentar = () => consultasSaldo.forEach((consulta) => void consulta?.refetch());

  const eliminar = useEliminarPagoFactura();
  const registrarActividad = useRegistrarActividad();
  const [pagoAEliminar, setPagoAEliminar] = useState<string | null>(null);
  const [pagoACancelar, setPagoACancelar] = useState<PagoRow | null>(null);
  const [previewRep, setPreviewRep] = useState<{ id: string; label: string; uuidRep?: string } | null>(null);
  const abrirPreview = useCallback((id: string, label: string, uuidRep?: string) => setPreviewRep({ id, label, uuidRep }), []);
  const { id: pagoId, uuidRep } = previewRep ?? {};

  const repController = useCancelarRepController(pagoACancelar, facturaId, facturaNumero);

  // El estado impide mostrar saldo por cobrar en facturas terminales.
  const resumen = calcularSaldoFactura(
    totalFactura, pagos, notasAplicadas, estadoFactura, saldoServidorQuery?.data,
  );

  const saldoDisponible = !isLoading && !lecturaFallida;
  const hayPagos = pagos.length > 0;

  const inconsistente = esEstadoInconsistente({
    isLoading,
    estadoFactura,
    pagosCount: pagos.length,
    notasAplicadasCount: notasAplicadas.length,
  });

  const handleEliminar = async () => {
    if (!canEdit || !pagoAEliminar) return;
    try {
      await eliminar.mutateAsync({ id: pagoAEliminar, facturaId });
      registrarActividad.mutate({
        accion: "eliminar",
        modulo: "facturas",
        entidad_id: facturaId,
        entidad_nombre: `Pago eliminado factura ${facturaNumero}`,
      });
      // NOTA: `notifySuccess` de éxito lo dispara el hook `useEliminarPagoFactura`.
      // Aquí sólo cerramos el diálogo.
      setPagoAEliminar(null);
    } catch {
      // El hook `useEliminarPagoFactura` ya muestra el toast con el error real.
      // Este catch sólo evita una promesa rechazada sin manejar desde el diálogo.
    }
  };

  return (
    <>
      <section className="lc-section space-y-3">
        <FacturaPagosHeader hayPagos={saldoDisponible && hayPagos && !esEstadoSinSaldo(estadoFactura)}
          liquidada={resumen.liquidada} pagada={estadoFactura === "Pagada"} />
        <div className="space-y-3">
          {saldoDisponible && <ResumenPagos resumen={resumen} moneda={moneda} conNotas={notasAplicadas.length > 0} />}
          {saldoDisponible && inconsistente && <FacturaEstadoInconsistenteAlert estadoFactura={estadoFactura} />}
          {lecturaFallida ? (
            <ErrorStateInline
              title="No pudimos cargar pagos y notas de crédito"
              message="El saldo no se puede calcular con certeza. Reintenta la lectura antes de registrar pagos."
              onRetry={reintentar}
              className="py-4"
            />
          ) : isLoading ? (
            <div className="space-y-2">
              <p role="status" className="text-body-sm text-muted-foreground">Calculando saldo…</p>
              <div aria-hidden><ListSkeleton rows={3} /></div>
            </div>
          ) : !hayPagos ? (
            <HistorialVacio facturaId={facturaId} soloLectura={soloLectura} estadoFactura={estadoFactura} />
          ) : (
            <HistorialPagos
              pagos={pagos} facturaId={facturaId} facturaNumero={facturaNumero} organizationId={organizationId}
              clienteNombre={clienteNombre} rfcCliente={rfcCliente}
              moneda={moneda} canEdit={canEdit} soloLectura={soloLectura}
              onEliminar={setPagoAEliminar} onCancelarRep={setPagoACancelar}
              onPreviewRep={abrirPreview}
            />
          )}
        </div>
      </section>

      <ConfirmActionDialog
        open={!!pagoAEliminar}
        onOpenChange={(o) => { if (!o) setPagoAEliminar(null); }}
        title="Eliminar pago"
        variant="destructive"
        confirmLabel="Eliminar"
        isPending={eliminar.isPending}
        onConfirm={handleEliminar}
        description={mensajeBaja(pagos.find(p => p.id === pagoAEliminar)?.lote_id)}
      />

      <DialogPreviewCfdiPdf
        open={!!previewRep}
        onOpenChange={(o) => !o && setPreviewRep(null)}
        pagoId={pagoId}
        uuidRep={uuidRep}
        title={previewRep ? `Complemento de pago ${previewRep.label}` : "Complemento de pago"}
      />

      <DialogCancelarRep
        open={!!pagoACancelar}
        onOpenChange={(o) => { if (!o) setPagoACancelar(null); }}
        pago={pagoACancelar} motivo={repController.motivo} onMotivoChange={repController.setMotivo}
        onConfirm={async () => {
          if (!canEdit) return;
          if ((await repController.confirmar()) === "accepted") setPagoACancelar(null);
        }}
        isPending={repController.isPending} resultado={repController.resultado}
      />
    </>
  );
}
