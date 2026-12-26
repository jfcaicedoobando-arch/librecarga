import { AlertTriangle } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { formatDate } from "@/lib/formatters";
import { type HistoryPreview, label } from "./bridge";

export function PreviewResult({ data }: { data: HistoryPreview }) {
  const period = formatDate(data.month, "MMMM yyyy");
  if (data.total === 0) return <p role="status">Sin movimientos para preparar en {period}.</p>;
  return (
    <div className="space-y-3">
      <p role="status" className="font-medium">Vista previa de {period} · {data.total} {data.total === 1 ? "movimiento" : "movimientos"}</p>
      <dl className="grid grid-cols-2 gap-3 rounded-md bg-muted p-3 sm:grid-cols-3">
        {[
          ["Sin incidencias", data.ready], ["Por revisar", data.review], ["Bajas", data.cancelled],
          ["Eventos nuevos", data.newEvents], ["En cola", data.queued], ["Sin cambios", data.unchanged],
        ].map(([title, value]) => (
          <div key={title}>
            <dt className="text-muted-foreground">{title}</dt>
            <dd className="text-body font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p>Aperturas incluidas · {data.openings}. Pendientes fuera del lote · {data.deferred}.</p>
      {data.issues.length > 0 && (
        <Alert variant="warning">
          <AlertTriangle className="size-4" aria-hidden />
          <AlertTitle>Motivos de revisión</AlertTitle>
          <AlertDescription>
            <ul className="mt-1 space-y-1">
              {data.issues.map(({ issue, total }) => (
                <li key={issue} className="break-words"><strong className="tabular-nums">{total}</strong> · {issue}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
      <details>
        <summary className="cursor-pointer font-medium text-primary">Desglose por tipo de movimiento</summary>
        <dl className="mt-2 divide-y">
          {data.kinds.map(({ kind, total }) => (
            <div key={kind} className="flex justify-between gap-3 py-1">
              <dt>{label(kind)}</dt>
              <dd className="tabular-nums">{total}</dd>
            </div>
          ))}
        </dl>
      </details>
      <p className="text-muted-foreground">
        LibrePaq cotejará los documentos y las pólizas existentes al recibir los movimientos.
      </p>
    </div>
  );
}
