/**
 * Historial de pagos, eliminación confirmada y cancelación de REP.
 * Reusa los hooks de lectura/mutación y el cálculo compartido de saldo.
 */
import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { ListSkeleton } from "@/components/shared/states/ListSkeleton";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { formatCurrency } from "@/lib/formatters";
import { usePagosFactura, useEliminarPagoFactura } from "@/features/facturacion/hooks";
import {
  useNotasCreditoAplicadas,
  useSaldoFacturaServidor,
} from "@/features/facturacion/hooks/useSaldoFactura";

import { calcularSaldoFactura } from "@/lib/financial/saldoFactura";
import { useRegistrarActividad } from "@/features/auditoria";
import { DialogPreviewCfdiPdf } from "@/features/facturacion/components/DialogPreviewCfdiPdf";
import { DialogCancelarRep } from "@/features/facturacion/components/DialogCancelarRep";
import { useCancelarRepController } from "@/features/facturacion/hooks/useCancelarRepController";
import { FacturaPagosTabla, type PagoRow } from "./FacturaPagosTabla";
import { FacturaPagosHeader } from "./FacturaPagosHeader";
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

function saldoClass(liquidada: boolean) {
  return `text-section tabular-nums ${liquidada ? "text-success" : "text-accent"}`;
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
  // N9: el importe del saldo lo manda la BD (NC ya convertidas a la moneda de
  // la factura); la lista de notas sigue alimentando la vista de documentos.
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
  const [previewRep, setPreviewRep] = useState<{ id: string; label: string } | null>(null);

  const repController = useCancelarRepController(pagoACancelar, facturaId, facturaNumero);

  // A1: canon único `@/lib/financial/saldoFactura` (descuenta pagos y NC
  // aplicadas). El estado entra al cálculo: las facturas terminales no pueden
  // mostrar saldo por cobrar.
  const { saldo, pagado: totalPagado, liquidada: sinSaldo } = calcularSaldoFactura(
    totalFactura, pagos, notasAplicadas, estadoFactura, saldoServidorQuery?.data,
  );

  const saldoDisponible = !isLoading && !lecturaFallida;
  const hayPagos = pagos.length > 0;
  const liquidada = sinSaldo && hayPagos;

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
      <Card>
        <FacturaPagosHeader hayPagos={saldoDisponible && hayPagos} liquidada={liquidada} />
        <CardContent className="space-y-3">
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
            <FacturaPagosTabla
              pagos={pagos} facturaId={facturaId} facturaNumero={facturaNumero} organizationId={organizationId}
              clienteNombre={clienteNombre} rfcCliente={rfcCliente}
              moneda={moneda} canEdit={canEdit} soloLectura={soloLectura}
              onEliminar={setPagoAEliminar} onCancelarRep={setPagoACancelar}
              onPreviewRep={(id, label) => setPreviewRep({ id, label })}
            />

          )}
          {saldoDisponible && (
          <div className="border-t pt-3 grid grid-cols-2 gap-2">
            <div>
              <p className="text-overline font-medium">Pagado</p>
              <p className="text-section tabular-nums">{formatCurrency(totalPagado, moneda)}</p>
            </div>
            <div className="text-right">
              <p className="text-overline font-medium">Saldo</p>
              <p className={saldoClass(liquidada)}>
                {formatCurrency(saldo, moneda)}
              </p>
            </div>
          </div>
          )}
        </CardContent>
      </Card>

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
        pagoId={previewRep?.id}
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
