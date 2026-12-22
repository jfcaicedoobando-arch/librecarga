import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import type { resolveSustitutaSnapshot } from "./cancelacion.ts";
import type { CancelacionInput } from "./helpers.ts";

interface Original {
  id: string;
  organization_id: string;
  sustituida_por: string | null;
  uuid_fiscal: string | null;
  cliente_id: string;
  moneda: string;
  ambiente: string | null;
}

type Sustituta = Awaited<ReturnType<typeof resolveSustitutaSnapshot>>;
type Solicitud = CancelacionInput & { sustituida_por_factura_id?: string };

function coincideVinculo(original: Original, nueva: Extract<Sustituta, { ok: true }>, solicitud: Solicitud) {
  if (solicitud.motivo !== "01" || nueva.original !== original.id) return false;
  if (solicitud.sustituida_por_factura_id && solicitud.sustituida_por_factura_id !== original.sustituida_por) return false;
  if (solicitud.sustituye_uuid && String(solicitud.sustituye_uuid).toUpperCase() !== nueva.uuid.toUpperCase()) return false;
  return original.organization_id === nueva.organizationId && original.ambiente === nueva.ambiente &&
    original.moneda === nueva.moneda && !!original.uuid_fiscal &&
    original.uuid_fiscal.toUpperCase() !== nueva.uuid.toUpperCase() &&
    ["Emitida", "Pagada", "Parcialmente pagada", "Vencida"].includes(nueva.estado);
}

/** Evitar una cancelación irreversible que el cierre local no podría registrar.
 * El llamador ya comprobó la organización y el rol fiscal. El cierre repite
 * las validaciones de cobros y proforma bajo bloqueo en PostgreSQL. */
export async function comprobarSustitucion(
  admin: SupabaseClient,
  original: Original,
  nueva: Sustituta,
  solicitud: Solicitud,
) {
  const id = original.sustituida_por;
  const org = original.organization_id;
  if (!id || !nueva.ok || !coincideVinculo(original, nueva, solicitud)) {
    return { error: "LC_SUSTITUCION_CFDI_NO_VIGENTE", message: "Revisa el vínculo y el estado de la factura sustituta." };
  }
  const sinVerificar = { error: "sustitucion_no_verificada", message: "No se pudo verificar la sustitución. Intenta de nuevo." };
  const pagos = await admin.from("pagos_factura").select("id").eq("organization_id", org)
    .eq("factura_id", original.id).is("deleted_at", null).limit(1);
  if (pagos.error || !pagos.data) return sinVerificar;
  if (!pagos.data.length && original.cliente_id === nueva.clienteId) return null;

  const expediente = await admin.from("refacturaciones").select("id").eq("organization_id", org)
    .eq("factura_original_id", original.id).eq("factura_nueva_id", id).eq("ruta_fiscal", "01")
    .eq("estado", "abierto").eq("cliente_origen_id", original.cliente_id)
    .eq("cliente_destino_id", nueva.clienteId).maybeSingle();
  if (expediente.error) return sinVerificar;
  if (expediente.data) return null;
  return pagos.data.length
    ? { error: "LC_FAC_SUSTITUCION_CON_PAGOS", message: "La factura ya tiene cobros. Revisa la refacturación." }
    : { error: "LC_SUSTITUCION_CFDI_NO_VIGENTE", message: "Revisa el cliente de la factura sustituta." };
}
