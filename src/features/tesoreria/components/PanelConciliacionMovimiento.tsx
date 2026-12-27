import { useState } from "react";
import { EstadoVinculoMovimiento } from "./EstadoVinculoMovimiento";
import type { VinculoPdfMovimiento } from "../hooks/useVinculosPdfPorMovimiento";
import { EyeOff, Trash2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { KpiCard } from "@/components/shared/KpiCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { useSugerirCandidatos, useConciliarPago, useIgnorarMovimiento, useDesconciliar, useEliminarMovimientoManual } from "@/features/tesoreria/hooks";
import { esMovimientoManual } from "@/features/tesoreria/services";
import { formatCurrency, formatDate } from "@/lib/formatters";
import type { MovimientoBBVA } from "@/features/tesoreria/services";
import type { SugerenciasResultado } from "@/features/tesoreria/services/sugerirCandidatos";
import { PanelCargoDirecto } from "./PanelCargoDirecto";

import { notifyError } from "@/lib/ui/appFeedback";
import { DetallePagoSheet } from "@/features/tesoreria/components/DetallePagoSheet";
import { refPagoDeMovimiento } from "@/features/tesoreria/domain/pagoDetalle";
import { limpiarConceptoBancario } from "@/features/tesoreria/domain/conceptoBancario";
import { EstadoPanelConciliacion } from "@/features/tesoreria/components/PanelConciliacionEstados";
import { usePermissions } from "@/hooks/shared/usePermissions";
interface Props {
  movimiento: MovimientoBBVA | null;
  onClose: () => void;
  /** Moneda de la cuenta bancaria del movimiento (presentación). */
  moneda?: string;
  vinculo?: VinculoPdfMovimiento;
}

/** MNY-P2.6: valores por omisión de las sugerencias (lista + señal `truncado`). */
function desempacarSugerencias(s: SugerenciasResultado | undefined) {
  return { candidatos: s?.candidatos ?? [], truncado: s?.truncado ?? false };
}

function movimientoParaCandidatos(movimiento: MovimientoBBVA | null) {
  return movimiento?.traspaso_id ? null : movimiento;
}

function useRevisionPago(movimiento: Props["movimiento"], vinculo: Props["vinculo"]) {
  const [revisarPago, mostrarPago] = useState<string | null>(null);
  const directo = vinculo?.directo && movimiento?.id !== revisarPago;
  const consulta = useSugerirCandidatos(directo ? null : movimientoParaCandidatos(movimiento));
  return { directo, mostrarPago, consulta };
}

function puedeEliminar(m: MovimientoBBVA, permiso: boolean) {
  return permiso && esMovimientoManual(m) && m.estado_conciliacion !== "Conciliado";
}

export function PanelConciliacionMovimiento({ movimiento, onClose, vinculo, moneda = "MXN" }: Props) {
  const { canCapturarMovimientoBancario: puedeCapturar } = usePermissions();
  const { directo, mostrarPago, consulta } = useRevisionPago(movimiento, vinculo);
  const { data: sugerencias, isLoading, isFetching, isError, refetch } = consulta;
  const { candidatos, truncado } = desempacarSugerencias(sugerencias);
  const conciliar = useConciliarPago();
  const ignorar = useIgnorarMovimiento();
  const desconciliar = useDesconciliar();
  const eliminar = useEliminarMovimientoManual();
  const [openIgnorar, setOpenIgnorar] = useState(false);
  const [openEliminar, setOpenEliminar] = useState(false);
  const [verPago, setVerPago] = useState(false);
  const [motivo, setMotivo] = useState("");

  if (!movimiento) {
    return (
      <Card><CardContent className="p-6 text-center text-body text-muted-foreground">
        Selecciona un movimiento de la izquierda para ver candidatos a conciliar.
      </CardContent></Card>
    );
  }

  const refPago = refPagoDeMovimiento(movimiento);
  const esCargo = Number(movimiento.cargo) > 0;
  const monto = esCargo ? Number(movimiento.cargo) : Number(movimiento.abono);

  // 13.85.10 — Toasts viven en los hooks (`useConciliarPago`, `useIgnorarMovimiento`, `useDesconciliar`).
  // Aquí sólo coordinamos cierre del panel y reset de inputs.
  const onConciliar = (tipo: "cxc" | "cxp", pagoId: string) => {
    conciliar.mutate(
      { movId: movimiento.id, tipo, pagoId },
      { onSuccess: () => onClose() },
    );
  };

  const onIgnorar = () => {
    if (!motivo.trim()) return notifyError(undefined, { title: "Captura un motivo", method: "FEATURES_TESORERIA_COMPONENTS_PANELCONCILIACIONMOVIMIENTO_2" });
    ignorar.mutate(
      { movId: movimiento.id, motivo: motivo.trim() },
      { onSuccess: () => { setOpenIgnorar(false); setMotivo(""); onClose(); } },
    );
  };

  const onEliminar = () => {
    if (!movimiento) return;
    eliminar.mutate(movimiento.id, {
      onSuccess: () => { setOpenEliminar(false); onClose(); },
    });
  };

  const onDesconciliar = () => {
    desconciliar.mutate(movimiento.id, {
      onSuccess: () => onClose(),
    });
  };


  const eliminarManual = puedeEliminar(movimiento, puedeCapturar) && (
    <Button
      variant="outline"
      size="sm"
      onClick={() => setOpenEliminar(true)}
      className="w-full text-destructive hover:text-destructive"
    >
      <Trash2 className="h-4 w-4 mr-2" />
      Eliminar movimiento manual
    </Button>
  );
  return (
    <Card>
      <CardContent className="p-4 space-y-3">
        <KpiCard
          label={`${formatDate(movimiento.fecha)} · ${esCargo ? "Cargo" : "Abono"}`}
          value={`${esCargo ? "−" : "+"} ${formatCurrency(monto, moneda)}`}
          variant={esCargo ? "destructive" : "success"}
          sublabel={limpiarConceptoBancario(movimiento.concepto)}
          className="border-none shadow-none"
        >
          {movimiento.referencia && (
            <p className="text-body-sm text-muted-foreground">Ref: {movimiento.referencia}</p>
          )}
        </KpiCard>

        {vinculo && <EstadoVinculoMovimiento pagos movimiento={movimiento} vinculo={vinculo} cerrar={onClose} />}
        {directo ? <PanelCargoDirecto revisar={() => mostrarPago(movimiento.id)} /> :
          <EstadoPanelConciliacion eliminar={eliminarManual} movimiento={movimiento} refPago={refPago}
            onVerPago={() => setVerPago(true)} onDesconciliar={onDesconciliar}
            candidatos={candidatos}
            truncado={truncado}
            hasData={sugerencias !== undefined}
            isLoading={isLoading}
            isFetching={isFetching}
            isError={isError}
            onRetry={() => { void refetch(); }}
            isPending={conciliar.isPending}
            onConciliar={onConciliar}
            onIgnorar={() => setOpenIgnorar(true)}
          />}

        {movimiento.estado_conciliacion === "Ignorado" && eliminarManual}
      </CardContent>

      <DetallePagoSheet
        ref_pago={verPago ? refPago : null}
        onOpenChange={(open) => { if (!open) setVerPago(false); }}
      />

      <FormDialogShell
        open={openIgnorar}
        onOpenChange={(o) => { if (!ignorar.isPending) setOpenIgnorar(o); }}
        isDirty={Boolean(motivo.trim())}
        busy={ignorar.isPending}
        icon={EyeOff}
        title="Ignorar movimiento"
        description="El movimiento dejará de figurar entre los pendientes y puede quedar fuera de los envíos a LibrePaq."
        size="md"
        footer={
          <>
            <FormDialogCancelarBoton onCancelar={() => setOpenIgnorar(false)} disabled={ignorar.isPending} />
            <Button onClick={onIgnorar} loading={ignorar.isPending} disabled={ignorar.isPending || !motivo.trim()}>Ignorar</Button>
          </>
        }
      >
        <div className="space-y-2">
          <Label htmlFor="conciliacion-motivo-ignorar">Motivo</Label>
          <Input id="conciliacion-motivo-ignorar" value={motivo} disabled={ignorar.isPending} onChange={(e) => setMotivo(e.target.value)} placeholder="Comisión bancaria, traspaso interno…" />
        </div>
      </FormDialogShell>

      <ConfirmActionDialog
        open={openEliminar}
        onOpenChange={(o) => { if (!eliminar.isPending) setOpenEliminar(o); }}
        title="Eliminar movimiento manual"
        description={
          <>
            <p className="mb-2">El movimiento dejará de aparecer en la conciliación y en los totales de la cuenta. Sólo aplica a movimientos capturados a mano y no conciliados.</p>
            <p className="font-medium text-foreground">{movimiento.concepto}</p>
            <p className="tabular-nums text-muted-foreground">
              {formatDate(movimiento.fecha)} · {esCargo ? "Cargo" : "Abono"} de {formatCurrency(monto, moneda)}
            </p>
          </>
        }
        confirmLabel="Eliminar"
        variant="destructive"
        isPending={eliminar.isPending}
        onConfirm={onEliminar}
      />
    </Card>
  );
}
