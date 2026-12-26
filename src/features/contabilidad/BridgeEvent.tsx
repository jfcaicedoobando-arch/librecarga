import PaginationControls from "@/components/shared/PaginationControls";
import { Link } from "react-router";
import { formatDate } from "@/lib/formatters";
import { BridgeReviewScope } from "./BridgeReview";
import { MovementSource } from "./BridgePanels";
import { isLinked, type Overview } from "./bridge";

export function SingleEvent({ org, eventId, link, pilotStart }: {
  org: string; eventId: string; link: Overview["link"]; pilotStart?: string;
}) {
  const connected = isLinked(link);
  const paused = link?.state === "paused";
  return (
    <BridgeReviewScope pilotStart={pilotStart}>
      {connected ? <>
        <p role="status" className="text-body-sm">
          <span className="font-mono">{link.rfc}</span> · {link.suspended || link.remote_suspended ? "Envíos suspendidos" : paused
            ? "Envíos contables en pausa" : "Envíos contables activos"}
          {pilotStart && !link.suspended && !link.remote_suspended && " · La recepción de estados bancarios se verifica por separado."}
        </p>
        <MovementSource org={org} id={eventId} connected company={pilotStart ? link.company : undefined} />
      </> : <p role="status">La conexión con LibrePaq no está disponible para consultar este movimiento.</p>}
      <Link className="inline-flex min-h-11 items-center text-primary underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0" to="/contabilidad/librepaq?seccion=movimientos">
        Ver todos los movimientos
      </Link>
    </BridgeReviewScope>
  );
}

export function BatchStatus({ result, link }: { result: Overview; link: NonNullable<Overview["link"]> }) {
  const suspended = link.suspended || link.remote_suspended;
  return <div className="mb-3 text-body-sm">
    <p className="tabular-nums">{result.total} {result.total === 1 ? "evento" : "eventos"}{result.batchOnly ? " del lote" : ""}</p>
    {link.history_month && <p>Envíos limitados a {formatDate(link.history_month, "MMMM yyyy")}.</p>}
    {(link.state === "paused" || suspended) && <p>{suspended ? "Envíos suspendidos" : "Envíos contables en pausa"}</p>}
  </div>;
}

export function BridgePager({ tab, total, page, setPage }: {
  tab: string; total: number; page: number; setPage: (page: number) => void;
}) {
  if (!["Movimientos", "Historial"].includes(tab)) return null;
  return <PaginationControls page={page} totalPages={Math.ceil(total / 50)} total={total} pageSize={50}
    onPageChange={setPage} hideWhenSinglePage />;
}
