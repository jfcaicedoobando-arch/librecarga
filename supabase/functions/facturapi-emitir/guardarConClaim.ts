import type { EmitirInput } from "./types.ts";
import { jsonResponse } from "../_shared/response.ts";

const transitorios = new Set(["55P03", "40001", "40P01"]);
const diagnosticos = new Set([...transitorios, "23505", "23503", "23514", "23502", "P0001", "57014"]);

type Contexto = Pick<EmitirInput, "supabase" | "facturaId" | "claim"> & { organizationId: string };
type Identidad = { facturapi_id: string; uuid_fiscal: string };

/** Solo se reintenta la escritura local y siempre con el mismo claim, nunca el PAC. */
export async function guardarConClaim(
  { supabase, facturaId, claim, organizationId }: Contexto,
  cambios: Identidad & Record<string, unknown>,
): Promise<Response | null> {
  const actualizar = (patch: Record<string, unknown>) => supabase.from("facturas")
    .update(patch).eq("id", facturaId).eq("organization_id", organizationId)
    .eq("facturapi_id", claim.claimTag).is("deleted_at", null);

  let codigo = "";
  let perdido = false;
  for (const pausa of [0, 150, 450]) {
    if (pausa) await new Promise((resolve) => setTimeout(resolve, pausa));
    try {
      const { data, error } = await actualizar(cambios).select("id").maybeSingle();
      if (!error && data) return null;
      perdido = !error;
      codigo = error?.code ?? "";
      if (!transitorios.has(codigo)) break;
    } catch {
      codigo = "";
      break;
    }
  }

  const estado = await verificarRegistro({ supabase, facturaId, claim, organizationId }, cambios);
  if (estado === "confirmado") return null;
  if (estado === "perdido") perdido = true;
  if (!perdido) {
    try {
      // Recuperar timbrado consulta primero este id y luego external_id. Nunca soltar el claim.
      await actualizar({
        facturapi_pendiente_id: cambios.facturapi_id,
        facturapi_pendiente_at: new Date().toISOString(),
      }).is("facturapi_pendiente_id", null);
    } catch {
      // Si la BD sigue indisponible, el claim original conserva el external_id.
    }
  }
  return jsonResponse({
    error: perdido ? "claim_perdido" : "db_update_failed",
    reintentable: false, recuperacion_requerida: true,
    pg_code: diagnosticos.has(codigo) ? codigo : undefined,
    message: "El CFDI se timbró, pero no se confirmó su registro. No vuelvas a timbrar. Usa 'Recuperar timbrado' para sincronizarlo.",
  }, perdido ? 409 : 500);
}

async function verificarRegistro(
  { supabase, facturaId, claim, organizationId }: Contexto,
  cambios: Identidad,
) {
  // Un acuse perdido o un webhook concurrente pueden haber completado la misma operación.
  try {
    const { data, error } = await supabase.from("facturas").select("facturapi_id,uuid_fiscal")
      .eq("id", facturaId).eq("organization_id", organizationId).is("deleted_at", null).maybeSingle();
    if (!error && data?.facturapi_id === cambios.facturapi_id &&
      data?.uuid_fiscal?.toUpperCase() === cambios.uuid_fiscal.toUpperCase()) return "confirmado";
    if (!error && data && data.facturapi_id !== claim.claimTag) return "perdido";
  } catch {
    // El CAS inferior sigue protegiendo cualquier timbrado concurrente.
  }
  return "incierto";
}
