import { type Link, request, SyncError } from "./client.ts";

type Capability = "bankStatements" | "bankSettlementDate" | "costCoverage";

function accepts(reply: Record<string, unknown> | null, feature: Capability) {
  // Un receptor anterior podría convertir la lectura en movimientos al recibir la versión comprobada.
  return feature === "costCoverage"
    ? reply?.costCoverage === 1
    : reply?.bankStatements === 1 && reply.bankDocuments === 1 &&
      (feature !== "bankSettlementDate" || reply.bankSettlementDate === 1);
}

// El GET autenticado comprueba sólo el vínculo. No incluye datos del documento.
export async function checkDocumentReceiver(link: Link, feature: Capability, get: typeof request = request) {
  const upgrade = feature === "costCoverage" ? "LC_COST_UPGRADE" : "LC_BANK_UPGRADE";
  if (!link.conciliacion_2027 || !link.company || !link.credential || link.suspended || link.remote_suspended ||
    !["active", "paused"].includes(link.state)) throw new SyncError("LC_SUSPENDED", 409);
  const reply = await get(link, "document-capabilities").catch((error) => {
    if (error instanceof SyncError && [404, 405].includes(error.status)) throw new SyncError(upgrade, 503);
    throw error;
  });
  if (!accepts(reply, feature)) throw new SyncError(upgrade, 503);
  if (
    reply.company !== link.company || reply.org !== link.org || reply.rfc !== link.rfc ||
    reply.cutoff !== link.cutoff || reply.suspended !== false
  ) throw new SyncError("LC_SUSPENDED", 409);
}
