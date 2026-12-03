/**
 * Fallback de datos de contacto para convertir un prospecto a cliente cuando
 * `cotizacion.prospecto_*` viene vacío: lee `crm_leads` y, si falta, el
 * primer contacto vigente vinculado en `crm_oportunidad_contacto`.
 */
import { supabase } from "@/integrations/supabase/client";

export interface ContactoProspecto {
  contacto: string;
  email: string;
  telefono: string;
}

const VACIO: ContactoProspecto = { contacto: "", email: "", telefono: "" };

const limpio = (valor?: string | null) => valor?.trim() ?? "";

async function leerContactoLead(oportunidadId: string): Promise<ContactoProspecto> {
  const { data: op } = await supabase
    .from("crm_oportunidades")
    .select("lead_id")
    .eq("id", oportunidadId)
    .is("deleted_at", null)
    .maybeSingle();
  if (!op?.lead_id) return VACIO;

  const { data: lead } = await supabase
    .from("crm_leads")
    .select("contacto, email, telefono")
    .eq("id", op.lead_id)
    .is("deleted_at", null)
    .maybeSingle();
  if (!lead) return VACIO;

  return {
    contacto: limpio(lead.contacto),
    email: limpio(lead.email),
    telefono: limpio(lead.telefono),
  };
}

async function leerContactoVinculado(oportunidadId: string): Promise<ContactoProspecto> {
  const { data: vinculo } = await supabase
    .from("crm_oportunidad_contacto")
    .select("contacto:crm_contactos(nombre, email, telefono, deleted_at)")
    .eq("oportunidad_id", oportunidadId)
    .limit(1)
    .maybeSingle();
  const c = (vinculo as {
    contacto?: { nombre?: string | null; email?: string | null; telefono?: string | null; deleted_at?: string | null } | null;
  } | null)?.contacto;
  if (!c || c.deleted_at) return VACIO;

  return {
    contacto: limpio(c.nombre),
    email: limpio(c.email),
    telefono: limpio(c.telefono),
  };
}

/** Falla suave: si no hay oportunidad o falla la lectura, devuelve cadenas vacías. */
export async function fetchContactoProspecto(oportunidadId: string | null): Promise<ContactoProspecto> {
  if (!oportunidadId) return VACIO;
  const desdeLead = await leerContactoLead(oportunidadId);
  if (desdeLead.contacto && desdeLead.email && desdeLead.telefono) return desdeLead;

  const vinculado = await leerContactoVinculado(oportunidadId);
  return {
    contacto: desdeLead.contacto || vinculado.contacto,
    email: desdeLead.email || vinculado.email,
    telefono: desdeLead.telefono || vinculado.telefono,
  };
}
