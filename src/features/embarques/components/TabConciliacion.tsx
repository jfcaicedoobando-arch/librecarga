/**
 * Pestaña "Conciliación" del detalle de embarque.
 *
 * Foco reducido (v13.216.1): sólo lo que no vive en el tab Costos.
 *   - Banner con la "Decisión aplicada" sobre la tarifa cotizada.
 *   - Vista 3 columnas: Cotizado · Refrescado (tarifa vigente) · Real.
 *
 * El detalle por proveedor + facturas ligadas y la Δ cotizado-vs-real
 * ahora viven en el tab Costos (`TabCostos`), agrupados por proveedor.
 */
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useEmbarqueTarifaInfo } from "@/features/embarques/hooks/useEmbarqueTarifaInfo";
import { ReconciliacionTresColumnas } from "@/features/embarques/components/reconciliacion/ReconciliacionTresColumnas";
import { ExpedienteContable } from "./ExpedienteContable";

const DECISION_NICE: Record<string, string> = {
  sin_cambios: "Sin cambios respecto a la tarifa cotizada",
  mantenida_por_operaciones: "Mantenida por operaciones (delta absorbido)",
  refrescada: "Refrescada desde la tarifa vigente",
  sustituida: "Sustituida por otra tarifa",
  reaprobada_ventas: "Re-aprobada por ventas",
};

interface Props {
  embarqueId: string;
  destinoComplementario?: boolean;
}

export function TabConciliacion({ embarqueId, destinoComplementario }: Props) {
  const { data: tarifaInfo } = useEmbarqueTarifaInfo(embarqueId);
  const decisionLabel = tarifaInfo?.tarifa_decision
    ? DECISION_NICE[tarifaInfo.tarifa_decision] ?? tarifaInfo.tarifa_decision
    : null;

  return (
    <div className="space-y-6">
      <ExpedienteContable embarqueId={embarqueId} />
      {decisionLabel && (
        <Alert variant="info" className="px-3 py-2 text-body-sm text-foreground">
          <AlertDescription className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-info">Decisión aplicada:</span>
            <span>{decisionLabel}</span>
            <span className="text-muted-foreground">— ver pestaña Resumen → Origen de costos para el detalle.</span>
          </AlertDescription>
        </Alert>
      )}


      <Card>
        <CardHeader className="pb-2">
          <CardTitle>{destinoComplementario ? "Conciliación de costos de la fusión" : "Reconciliación 3 columnas (Cotizado · Refrescado · Real)"}</CardTitle>
        </CardHeader>
        <CardContent>
          <ReconciliacionTresColumnas embarqueId={embarqueId} destinoComplementario={destinoComplementario} />
        </CardContent>
      </Card>

      <p className="text-body-sm text-muted-foreground">
        {destinoComplementario ? "Consulta las facturas y los pagos en su expediente original." : <>
          El detalle por proveedor y las facturas ligadas ahora viven en la pestaña <span className="font-medium">Costos</span>.
        </>}
      </p>
    </div>
  );
}
