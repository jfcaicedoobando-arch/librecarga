import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
/**
 * Alta provisional de agentes (desde Nueva tarifa) y aprobación por Contabilidad.
 * Ambas operaciones viven en RPCs atómicas con candado de org y rol.
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap, run } from "@/lib/supabase/response";

export interface AgenteProvisionalInput {
  nombre: string;
  pais: string;
  contacto?: string;
  email?: string;
}

export async function crearAgenteProvisional(input: AgenteProvisionalInput): Promise<string> {
  return unwrap<string>(
    supabase.rpc("crear_agente_provisional", {
      p_nombre: input.nombre.trim(),
      p_pais: input.pais.trim().toUpperCase() || "CN",
      p_contacto: input.contacto?.trim() || undefined,
      p_email: input.email?.trim() || undefined,
    }),
  );
}

export async function aprobarProveedorProvisional(proveedorId: string): Promise<void> {
  await run(supabase.rpc("aprobar_proveedor_provisional", { p_proveedor_id: proveedorId }));
}

export interface ProveedorProvisional { id: string; nombre: string }

export async function fetchProveedoresProvisionales(
  organizationId?: string | null,
): Promise<ProveedorProvisional[]> {
  return leerTodasLasPaginas("proveedores.provisionales", (desde, hasta) => {
    const query = supabase.from("proveedores").select("id, nombre")
      .eq("estado_alta", "provisional").is("deleted_at", null);
    if (organizationId) query.eq("organization_id", organizationId);
    return query.order("created_at").order("id").range(desde, hasta);
  });
}

/** Roles que muestran la aprobación en la UI: subconjunto restringido de la autoridad existente del backend. */
export const ROLES_APRUEBAN_PROVEEDOR = ["admin", "admin_org", "contador"] as const;

export function puedeAprobarProveedor(rol: string | null | undefined): boolean {
  return (ROLES_APRUEBAN_PROVEEDOR as readonly string[]).includes(rol ?? "");
}

export interface DatosAprobacionProveedor {
  rfc?: string | null;
  contacto?: string | null;
  email?: string | null;
  clabe?: string | null;
  swift_bic?: string | null;
  iban?: string | null;
}

/**
 * Campos requeridos antes de aprobar un proveedor provisional o registrarle
 * anticipos (espejo exacto de `aprobar_proveedor_provisional`).
 */
export function datosFaltantesAprobacionProveedor(p: DatosAprobacionProveedor): string[] {
  const faltan: string[] = [];
  if (!p.rfc?.trim()) faltan.push("RFC / Tax ID");
  if (!p.contacto?.trim()) faltan.push("Contacto");
  if (!p.email?.trim()) faltan.push("Correo");
  if (!p.clabe?.trim() && !p.swift_bic?.trim() && !p.iban?.trim()) {
    faltan.push("Datos bancarios (CLABE, SWIFT o IBAN)");
  }
  return faltan;
}

export function motivoBloqueoAnticipoProvisional(
  p: DatosAprobacionProveedor & { estado_alta?: string | null },
): string | undefined {
  if (p.estado_alta !== "provisional") return undefined;
  const faltan = datosFaltantesAprobacionProveedor(p);
  return faltan.length > 0 ? `Completa datos fiscales y bancarios: ${faltan.join(", ")}.` : undefined;
}
