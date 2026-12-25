import { requireResult, type SupabaseClient, SyncError } from "./client.ts";

export type ExceptionInput = {
  action: string;
  org: string;
  page?: number;
  id?: string;
  search?: string;
  stage?: string;
  owner?: string;
  status?: string;
  area?: string;
  operation?: string;
  revision?: number;
};

const uuid = (id?: string) => typeof id === "string" && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id);
function invalid(): never {
  throw new SyncError("Revisa los datos de la excepción.", 422);
}

function filters(input: ExceptionInput, page: number) {
  const { area, status, stage, owner, search, id } = input;
  if (search !== undefined && (typeof search !== "string" || search.length > 100)) invalid();
  if (owner !== undefined && !["all", "mine", "none"].includes(owner) && !uuid(owner)) invalid();
  if (id !== undefined && !uuid(id)) invalid();
  for (const value of [area, status, stage]) {
    if (value !== undefined && (typeof value !== "string" || !/^[a-z_]{1,24}$/.test(value))) invalid();
  }
  return { page, area, status, stage, owner, search: search?.trim(), eventId: id };
}

async function query(db: SupabaseClient, name: string, params: Record<string, unknown>) {
  const reply = await db.rpc(name, params);
  switch (reply.error?.message) {
    case "LC_FORBIDDEN": throw new SyncError("No tienes acceso a este caso.", 403);
    case "LC_EXCEPTION_STALE": throw new SyncError("El caso cambió. Consulta el estado actual antes de continuar.", 409);
    case "LC_EXCEPTION_CLOSED": throw new SyncError("El movimiento se resolvió o fue sustituido.", 409);
    case "LC_EXCEPTION_OWNER": throw new SyncError("Selecciona un responsable autorizado para este caso.", 422);
    case "LC_EXCEPTION_INVALID": invalid();
  }
  return requireResult(reply);
}

export async function exceptionRequest(db: SupabaseClient, actor: string, input: ExceptionInput) {
  const { page = 0, id } = input;
  const scope = { p_actor: actor, p_org: input.org };
  if (!Number.isSafeInteger(page) || page < 0 || page > 100000) invalid();
  if (input.action === "exceptions") {
    return query(db, "lp_exceptions", { ...scope, p_query: filters(input, page) });
  }
  if (!uuid(id)) invalid();
  if (input.action === "exception-history") {
    return query(db, "lp_exception_history", { ...scope, p_event: id, p_page: page });
  }
  return query(db, "lp_exception_action", { ...scope, ...actionParams(input) });
}

function actionParams(input: ExceptionInput) {
  const { id, revision, operation, owner } = input;
  if (input.action !== "exception-action" || revision === undefined || !Number.isSafeInteger(revision) ||
    revision < 0 || revision > 2147483647 || !operation ||
    !["assign", "take", "unassign", "work", "verify", "reopen"].includes(operation)) invalid();
  if (operation === "assign" ? !uuid(owner) : owner !== undefined) invalid();
  return { p_event: id, p_revision: revision, p_action: operation, p_owner: owner ?? null };
}
