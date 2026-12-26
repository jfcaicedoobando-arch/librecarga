/**
 * Sub-vista del resultado (extraída para reducir la complejidad del dialog padre).
 * Incluye la acción manual "Limpiar estado local (verificado)" cuando FacturAPI
 * confirma en vivo que no hay solicitud de cancelación abierta pero la factura
 * local sigue con `cancellation_status = pending`/`verifying`.
 */
import { AlertCircle, CheckCircle2, Eraser } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useLimpiarPendingVerificado } from "@/features/facturacion/hooks/useLimpiarPendingVerificado";
import type { ConsultarFacturapiResult } from "@/features/facturacion/services/facturapi";
import { ConsultaXmlCard } from "./ConsultaXmlCard";
import { ConsultaRepsTable } from "./ConsultaRepsTable";

function fmt(v: string | null | undefined): string {
  return v ? v : "—";
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-2 text-body">
      <span className="text-muted-foreground">{label}</span>
      <span className={mono ? "font-mono text-body-sm truncate max-w-[60%]" : "font-medium"}>{value}</span>
    </div>
  );
}

function RemotoCard({ r }: { r: ConsultarFacturapiResult["remoto"] }) {
  return (
    <div className="rounded-lg border p-3 space-y-2">
      <div className="text-body-sm font-semibold text-muted-foreground uppercase">En FacturApi</div>
      <Row label="status" value={fmt(r.status)} />
      <Row label="cancellation_status" value={fmt(r.cancellation_status)} />
      <Row label="canceled_at" value={r.canceled_at ?? "—"} />
      <Row label="UUID" value={r.uuid ?? "—"} mono />
      <Row label="Folio" value={r.folio ? `${r.serie ?? ""}${r.folio}` : "—"} />
    </div>
  );
}

function LocalCard({ l }: { l: ConsultarFacturapiResult["local"] }) {
  return (
    <div className="rounded-lg border p-3 space-y-2">
      <div className="text-body-sm font-semibold text-muted-foreground uppercase">En Libre Carga</div>
      <Row label="estado" value={fmt(l.estado)} />
      <Row label="cancellation_status" value={fmt(l.cancellation_status)} />
      <Row label="UUID" value={l.uuid_fiscal ?? "—"} mono />
    </div>
  );
}

function DivergenciasAlert({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <Alert variant="destructive">
      <AlertCircle className="h-4 w-4" />
      <AlertDescription>
        <div className="font-semibold mb-1">Divergencias detectadas:</div>
        <ul className="list-disc ml-4 text-body space-y-1">
          {items.map((d) => <li key={d}>{d}</li>)}
        </ul>
      </AlertDescription>
    </Alert>
  );
}

function RelacionadosList({ docs }: { docs: ConsultarFacturapiResult["remoto"]["related_documents"] }) {
  if (docs.length === 0) return null;
  return (
    <div className="rounded-lg border p-3">
      <div className="text-body-sm font-semibold text-muted-foreground uppercase mb-2">
        Documentos relacionados ({docs.length})
      </div>
      <p className="text-body-sm text-muted-foreground mb-2">
        Si el SAT rechaza la cancelación, revisa que estos documentos ya estén cancelados también.
      </p>
      <ul className="text-body space-y-1">
        {docs.map((doc, idx) => (
          <li key={idx} className="flex items-center gap-2 flex-wrap">
            {doc.relationship && <Badge variant="outline">{doc.relationship}</Badge>}
            {doc.folio && <span>{doc.serie ?? ""}{doc.folio}</span>}
            {doc.uuid && <span className="text-body-sm font-mono text-muted-foreground">{doc.uuid}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

interface Props {
  data: ConsultarFacturapiResult;
  facturaId: string | null;
}

function LimpiarPendingCta({ facturaId, data }: Props) {
  const remoteCs = (data.remoto.cancellation_status ?? "").trim().toLowerCase();
  const localCs = (data.local.cancellation_status ?? "").trim().toLowerCase();
  const puedeLimpiar =
    !!facturaId
    && remoteCs === ""
    && (localCs === "pending" || localCs === "verifying")
    && data.remoto.status !== "canceled";
  const { mutate, isPending } = useLimpiarPendingVerificado(facturaId);
  if (!puedeLimpiar) return null;
  return (
    <Alert variant="warning">
      <AlertCircle className="h-4 w-4" />
      <AlertDescription className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <span>
          FacturAPI confirma que <strong>no hay cancelación en curso</strong>, pero localmente sigue marcada como "En cancelación". Puedes limpiar el estado local para que vuelva a mostrarse como Emitida.
        </span>
        <Button
          size="sm"
          variant="outline"
          disabled={isPending}
          onClick={() => mutate({ facturaId: facturaId!, remoteCancellationStatus: data.remoto.cancellation_status ?? "" })}
        >
          <Eraser className="h-4 w-4 mr-1" />
          {isPending ? "Limpiando…" : "Limpiar estado local"}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

export function DialogConsultarFacturapiResult({ data, facturaId }: Props) {
  const enSync = data.divergencias.length === 0 && !data.reconciliada;
  return (
    <div className="space-y-4">
      {data.reconciliada && (
        <Alert variant="info">
          <CheckCircle2 className="h-4 w-4" />
          <AlertDescription>
            Se detectó divergencia y la factura local se reconcilió con FacturApi.
          </AlertDescription>
        </Alert>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <RemotoCard r={data.remoto} />
        <LocalCard l={data.local} />
      </div>
      <ConsultaXmlCard xml={data.xml} />
      <ConsultaRepsTable reps={data.reps} />
      <DivergenciasAlert items={data.divergencias} />
      <LimpiarPendingCta data={data} facturaId={facturaId} />
      <RelacionadosList docs={data.remoto.related_documents} />
      {enSync && (
        <Alert variant="info">
          <CheckCircle2 className="h-4 w-4" />
          <AlertDescription>
            El estado local coincide con lo que FacturApi reporta.
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
