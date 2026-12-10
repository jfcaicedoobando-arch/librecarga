/** Llamadas del Portal de Brokers: todo pasa por RPC, nunca por tablas CRM. */
import { supabase } from "@/integrations/supabase/client";
import type { ContactoBroker, EmpresaBroker } from "../domain/altaProspecto";
import { payloadAlta } from "../domain/altaProspecto";
import { paginaComisiones, paginaEmpresas, paginaSolicitudes } from "./paginasBroker";
export type { SolicitudBroker, ComisionBrokerFila } from "./paginasBroker";

export async function misEmpresas(pagina = 0) {
  const { data, error } = await supabase.rpc("broker_mis_empresas_pagina", { p_pagina: pagina });
  if (error) throw error;
  return paginaEmpresas.parse(data);
}

export interface OrgBroker { broker_id: string; organizacion: string }
export interface EmpresaEncontrada { empresa_id: string; nombre: string; tipo: string; etapa: string | null; es_mia: boolean }
export interface PeticionEmpresa { rol_contacto: string; relacion: string; tiempo_cierre: string }

export async function misOrganizaciones(): Promise<OrgBroker[]> {
  const { data, error } = await supabase.rpc("broker_mis_organizaciones");
  if (error) throw error;
  return data ?? [];
}

export async function buscarEmpresa(brokerId: string, texto: string): Promise<EmpresaEncontrada[]> {
  const { data, error } = await supabase.rpc("broker_buscar_empresa", { p_broker_id: brokerId, p_texto: texto });
  if (error) throw error;
  return data ?? [];
}

export async function solicitarEmpresa(brokerId: string, empresaId: string, p: PeticionEmpresa): Promise<void> {
  const { error } = await supabase.rpc("broker_solicitar_empresa", {
    p_broker_id: brokerId, p_empresa_id: empresaId,
    p_rol_contacto: p.rol_contacto.trim(), p_relacion: p.relacion.trim(), p_tiempo_cierre: p.tiempo_cierre.trim(),
  });
  if (error) throw error;
}

export async function altaProspecto(brokerId: string, e: EmpresaBroker, c: readonly ContactoBroker[]): Promise<void> {
  const p = payloadAlta(e, c);
  const { error } = await supabase.rpc("broker_alta_prospecto", {
    p_broker_id: brokerId, p_empresa: p.empresa, p_contactos: p.contactos,
  });
  if (error) throw error;
}

export async function misSolicitudes(pagina = 0) {
  const { data, error } = await supabase.rpc("broker_mis_solicitudes_pagina", { p_pagina: pagina });
  if (error) throw error;
  return paginaSolicitudes.parse(data);
}

export async function misComisiones(pagina = 0) {
  const { data, error } = await supabase.rpc("broker_mis_comisiones_pagina", { p_pagina: pagina });
  if (error) throw error;
  return paginaComisiones.parse(data);
}
