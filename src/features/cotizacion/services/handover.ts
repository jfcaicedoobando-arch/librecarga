import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabase/response";

export async function fetchHandover(cotizacionId: string, organizationId: string) {
  return unwrap(
    supabase.from("cotizacion_handovers")
      .select("id, cotizacion_id, organization_id, coordinador_id, created_at")
      .eq("cotizacion_id", cotizacionId)
      .eq("organization_id", organizationId)
      .maybeSingle(),
  );
}
interface CostoProveedor { proveedor: string; costeo_tarifa_id: string | null; costeo_tarifa_recargo_id: string | null }

/** Proveedor del flete: renglón base de la tarifa; si no hay, todos los proveedores capturados. */
export function proveedorDesdeCostos(rows: CostoProveedor[]): string | null {
  const conNombre = rows.filter((r) => r.proveedor?.trim());
  const flete = conNombre.filter((r) => r.costeo_tarifa_id && !r.costeo_tarifa_recargo_id);
  const nombres = [...new Set((flete.length ? flete : conNombre).map((r) => r.proveedor.trim()))];
  return nombres.length ? nombres.join(", ") : null;
}

async function fetchProveedorCostos(organizationId: string, cotizacionId: string) {
  const rows = await leerTodasLasPaginas("Proveedores del handover", (desde, hasta) =>
    supabase.from("cotizacion_costos")
      .select("proveedor, costeo_tarifa_id, costeo_tarifa_recargo_id")
      .eq("cotizacion_id", cotizacionId)
      .eq("organization_id", organizationId)
      .is("deleted_at", null)
      .order("id").range(desde, hasta), { lote: 200 },
  );
  return proveedorDesdeCostos(rows ?? []);
}

export async function fetchHandoverProveedores(
  organizationId: string, agenteId: string | null | undefined, navieraId: string | null | undefined, cotizacionId?: string,
) {
  const [agente, naviera, transportista] = await Promise.all([
    agenteId ? unwrap(supabase.from("costeo_agentes").select("nombre").eq("id", agenteId).eq("organization_id", organizationId).maybeSingle()) : null,
    navieraId ? unwrap(supabase.from("navieras").select("name").eq("id", navieraId).maybeSingle()) : null,
    cotizacionId ? fetchProveedorCostos(organizationId, cotizacionId) : null,
  ]);
  return { agente: agente?.nombre ?? null, naviera: naviera?.name ?? null, transportista };
}
