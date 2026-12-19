/**
 * Handler para listar usuarios vinculados a un agente de carga.
 * Extraído de `agenteHandlers.ts` para respetar el límite de líneas.
 */
import { authorizeOrgRole } from "../_shared/auth.ts";
import { jsonResponse, errorResponse } from "../_shared/response.ts";
import type { HandlerCtx } from "./handlers.ts";

const ROLES_LIST_AGENTES: readonly string[] = [
  "super_admin",
  "admin",
  "admin_org",
  "operador",
  "coordinador_logistico",
  "ejecutivo_pricing",
  "gerente_operaciones",
];

interface AgenteLinkRow {
  id: string;
  user_id: string;
  agente_id: string;
  organization_id: string;
  created_at: string;
}

async function cargarDetallesAgentes(adminClient: HandlerCtx["adminClient"], items: AgenteLinkRow[]) {
  const rows: Array<AgenteLinkRow & { email: string; last_sign_in_at: string | null; email_confirmed_at: string | null }> = [];
  const CHUNK_SIZE = 20;
  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    const chunk = items.slice(i, i + CHUNK_SIZE);
    const fetched = await Promise.all(chunk.map((l) => adminClient.auth.admin.getUserById(l.user_id)));
    for (let idx = 0; idx < chunk.length; idx++) {
      const l = chunk[idx];
      const u = fetched[idx]?.data?.user;
      rows.push({
        ...l,
        email: u?.email ?? "(desconocido)",
        last_sign_in_at: u?.last_sign_in_at ?? null,
        email_confirmed_at: u?.email_confirmed_at ?? null,
      });
    }
  }
  return rows;
}

export async function handleListAgentes(ctx: HandlerCtx): Promise<Response> {
  const { cors, log, callerId, adminClient, body } = ctx;
  const agente_id = typeof body.agente_id === "string" ? body.agente_id : "";
  if (!agente_id) {
    log.finish(400, "missing_fields", { user_id: callerId });
    return errorResponse("Falta agente_id", 400, cors);
  }

  const { data: agenteRow, error: agenteErr } = await adminClient
    .from("costeo_agentes")
    .select("id, organization_id")
    .eq("id", agente_id)
    .maybeSingle();
  if (agenteErr || !agenteRow) {
    log.finish(404, "agente_not_found", { user_id: callerId });
    return errorResponse("Agente no encontrado", 404, cors);
  }
  const agenteOrgId = (agenteRow as { organization_id: string }).organization_id;

  const allowed = await authorizeOrgRole(adminClient, callerId, agenteOrgId, ROLES_LIST_AGENTES);
  if (!allowed) {
    log.finish(403, "forbidden", { user_id: callerId, organization_id: agenteOrgId });
    return errorResponse("No autorizado", 403, cors);
  }

  const { data: links, error } = await adminClient
    .from("agente_users")
    .select("id, user_id, agente_id, organization_id, created_at")
    .eq("agente_id", agente_id);
  if (error) throw error;

  const rows = await cargarDetallesAgentes(adminClient, links ?? []);

  log.finish(200, "agente_users_listed", {
    user_id: callerId,
    payload: { count: rows.length, agente_id },
  });
  return jsonResponse(rows, 200, cors);
}
