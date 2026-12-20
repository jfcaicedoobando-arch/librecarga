import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
/**
 * Vínculos muchos-a-muchos del CRM por objetos (Fase 2).
 * Cada vínculo es un par de ids; ligar dos veces es idempotente (upsert).
 */
import { supabase } from "@/integrations/supabase/client";
import type { RefRow } from "./objetosCrm";

/** Tipo de vínculo soportado y sus columnas. */
export type TipoVinculo = "empresa-contacto" | "oportunidad-empresa" | "oportunidad-contacto";

function upsertVinculo(tipo: TipoVinculo, aId: string, bId: string) {
  switch (tipo) {
    case "empresa-contacto":
      return supabase.from("crm_empresa_contacto").upsert(
        { empresa_id: aId, contacto_id: bId },
        { onConflict: "empresa_id,contacto_id", ignoreDuplicates: true },
      );
    case "oportunidad-empresa":
      return supabase.from("crm_oportunidad_empresa").upsert(
        { oportunidad_id: aId, empresa_id: bId },
        { onConflict: "oportunidad_id,empresa_id", ignoreDuplicates: true },
      );
    case "oportunidad-contacto":
      return supabase.from("crm_oportunidad_contacto").upsert(
        { oportunidad_id: aId, contacto_id: bId },
        { onConflict: "oportunidad_id,contacto_id", ignoreDuplicates: true },
      );
  }
}

export async function ligar(tipo: TipoVinculo, aId: string, bId: string): Promise<void> {
  const { error } = await upsertVinculo(tipo, aId, bId);
  if (error) throw error;
}

export async function desligar(tipo: TipoVinculo, aId: string, bId: string): Promise<void> {
  const { error } = await borrar(tipo, aId, bId);
  if (error) throw error;
}

function borrar(tipo: TipoVinculo, aId: string, bId: string) {
  switch (tipo) {
    case "empresa-contacto":
      return supabase.from("crm_empresa_contacto").delete().eq("empresa_id", aId).eq("contacto_id", bId);
    case "oportunidad-empresa":
      return supabase.from("crm_oportunidad_empresa").delete().eq("oportunidad_id", aId).eq("empresa_id", bId);
    case "oportunidad-contacto":
      return supabase.from("crm_oportunidad_contacto").delete().eq("oportunidad_id", aId).eq("contacto_id", bId);
  }
}

type Embebido = { id: string; nombre: string } | null;

export interface VinculoCrmRow extends RefRow { empresaEliminada?: boolean }
type EmpresaEmbebida = RefRow & { deleted_at: string | null };

function aplanarEmpresas(filas: { crm_empresas: EmpresaEmbebida | null }[] | null): VinculoCrmRow[] {
  // Un embed nulo puede estar oculto por RLS: no inferir su nombre ni su estado.
  return (filas ?? []).map((f) => f.crm_empresas).filter((e): e is EmpresaEmbebida => e != null)
    .map((e) => ({ id: e.id, nombre: e.nombre, empresaEliminada: e.deleted_at !== null }))
    .sort((x, y) => x.nombre.localeCompare(y.nombre, "es-MX"));
}

function aplanar<K extends string>(filas: ReadonlyArray<Record<K, Embebido>> | null, clave: K): RefRow[] {
  return (filas ?? []).map((f) => f[clave]).filter((x): x is RefRow => x != null)
    .sort((x, y) => x.nombre.localeCompare(y.nombre, "es-MX"));
}

export async function contactosDeEmpresa(empresaId: string): Promise<RefRow[]> {
  const data = await leerTodasLasPaginas("Vínculos CRM", (desde, hasta) => supabase.from("crm_empresa_contacto")
    .select("crm_contactos!inner(id, nombre)").eq("empresa_id", empresaId).is("crm_contactos.deleted_at", null).order("contacto_id").range(desde, hasta), { lote: 200 });
  return aplanar(data, "crm_contactos");
}

export async function empresasDeContacto(contactoId: string): Promise<VinculoCrmRow[]> {
  const data = await leerTodasLasPaginas("Vínculos CRM", (desde, hasta) => supabase.from("crm_empresa_contacto")
    .select("crm_empresas(id, nombre, deleted_at)").eq("contacto_id", contactoId).order("empresa_id").range(desde, hasta), { lote: 200 });
  return aplanarEmpresas(data);
}

export async function oportunidadesDe(tipo: "empresa" | "contacto", id: string): Promise<RefRow[]> {
  const data = await leerTodasLasPaginas("Vínculos CRM", (desde, hasta) => tipo === "empresa"
    ? supabase.from("crm_oportunidad_empresa").select("crm_oportunidades!inner(id, nombre)").eq("empresa_id", id).is("crm_oportunidades.deleted_at", null).order("oportunidad_id").range(desde, hasta)
    : supabase.from("crm_oportunidad_contacto").select("crm_oportunidades!inner(id, nombre)").eq("contacto_id", id).is("crm_oportunidades.deleted_at", null).order("oportunidad_id").range(desde, hasta), { lote: 200 });
  return aplanar(data, "crm_oportunidades");
}

export async function empresasDeOportunidad(oportunidadId: string): Promise<VinculoCrmRow[]> {
  const data = await leerTodasLasPaginas("Vínculos CRM", (desde, hasta) => supabase.from("crm_oportunidad_empresa")
    .select("crm_empresas(id, nombre, deleted_at)").eq("oportunidad_id", oportunidadId).order("empresa_id").range(desde, hasta), { lote: 200 });
  return aplanarEmpresas(data);
}

export async function contactosDeOportunidad(oportunidadId: string): Promise<RefRow[]> {
  const data = await leerTodasLasPaginas("Vínculos CRM", (desde, hasta) => supabase.from("crm_oportunidad_contacto")
    .select("crm_contactos!inner(id, nombre)").eq("oportunidad_id", oportunidadId).is("crm_contactos.deleted_at", null).order("contacto_id").range(desde, hasta), { lote: 200 });
  return aplanar(data, "crm_contactos");
}
