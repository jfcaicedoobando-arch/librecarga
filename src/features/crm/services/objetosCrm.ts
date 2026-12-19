/**
 * Servicio CRM por objetos (Fase 2): Empresas y Contactos + sus vínculos.
 * Lecturas paginadas en servidor; el aislamiento por organización lo hace RLS.
 */
import { supabase } from "@/integrations/supabase/client";
import type { TipoPropiedad } from "./propiedadesCrm";
import { filaValor, type ValorEntrada } from "./valoresCrm";
import type { EmpresaProspecto } from "../domain/pasarEmpresaAProspecto";

export const OBJETOS_PAGE_SIZE = 25;

export interface EmpresaRow { id: string; nombre: string; cliente_id: string | null; estado_crm?: string | null; created_at: string }
export interface EmpresaDetalleRow extends EmpresaRow, EmpresaProspecto {}
export interface ContactoRow { id: string; nombre: string; email: string | null; telefono: string | null; created_at: string }
export interface Pagina<T> { filas: T[]; total: number }
export interface RefRow { id: string; nombre: string }

function rango(pagina: number) {
  const desde = pagina * OBJETOS_PAGE_SIZE;
  return [desde, desde + OBJETOS_PAGE_SIZE - 1] as const;
}

function limpiarBusqueda(texto: string): string {
  // Evita que comas/paréntesis rompan el filtro de PostgREST.
  return texto.trim().replace(/[%,()]/g, " ");
}

const EMPRESA_COLS = "id, nombre, cliente_id, estado_crm, created_at";

/**
 * `letra` filtra por la columna calculada `letra_empresa_crm` (puntaje A/B/C en servidor);
 * `estado` por el estado de la empresa (Lead/Prospecto/Cliente).
 */
export async function fetchEmpresas(busqueda: string, pagina: number, letra = "todas", estado = "todos"): Promise<Pagina<EmpresaRow>> {
  const [desde, hasta] = rango(pagina);
  let q = supabase.from("crm_empresas")
    .select(EMPRESA_COLS, { count: "exact" })
    .is("deleted_at", null).order("nombre").order("id", { ascending: true }).range(desde, hasta);
  const term = limpiarBusqueda(busqueda);
  if (term) q = q.ilike("nombre", `%${term}%`);
  if (letra !== "todas") q = q.eq("letra_empresa_crm", letra);
  // SAFE-CAST: columna del borrador; los tipos se regeneran al aceptar la migración.
  if (estado !== "todos") q = q.eq("estado_crm" as "nombre", estado);
  const { data, error, count } = await q;
  if (error) throw error;
  // SAFE-CAST: `estado_crm` llega con la migración del borrador; los tipos se regeneran al aceptarla.
  return { filas: (data ?? []) as unknown as EmpresaRow[], total: count ?? 0 };
}

export async function fetchContactos(busqueda: string, pagina: number): Promise<Pagina<ContactoRow>> {
  const [desde, hasta] = rango(pagina);
  let q = supabase.from("crm_contactos")
    .select("id, nombre, email, telefono, created_at", { count: "exact" })
    .is("deleted_at", null).order("nombre").order("id", { ascending: true }).range(desde, hasta);
  const term = limpiarBusqueda(busqueda);
  if (term) q = q.or(`nombre.ilike.%${term}%,email.ilike.%${term}%`);
  const { data, error, count } = await q;
  if (error) throw error;
  return { filas: data ?? [], total: count ?? 0 };
}

export async function fetchEmpresa(id: string): Promise<EmpresaDetalleRow | null> {
  const { data, error } = await supabase.from("crm_empresas")
    .select("id, nombre, cliente_id, estado_crm, created_at, created_by, organization_id, lead_origen_id, deleted_at")
    .eq("id", id).is("deleted_at", null).maybeSingle();
  if (error) throw error;
  return data;
}

export async function fetchContacto(id: string): Promise<ContactoRow | null> {
  const { data, error } = await supabase.from("crm_contactos")
    .select("id, nombre, email, telefono, created_at").eq("id", id).is("deleted_at", null).maybeSingle();
  if (error) throw error;
  return data;
}

type FilaValor = ReturnType<typeof filaValor> & { propiedad_id: string };

/** Convierte antes de insertar: un número inválido no deja un registro a medias. */
function prepararValores(valores: ValorInicial[]): FilaValor[] {
  return valores.map((v) => ({ propiedad_id: v.propiedadId, ...filaValor(v.tipo, v.valor) }))
    .filter((f) => f.valor_texto !== null || f.valor_numero !== null || f.valor_fecha !== null || f.opcion_ids !== null);
}

async function guardarValoresIniciales(filas: FilaValor[], registroId: string, objeto: string): Promise<void> {
  if (!filas.length) return;
  const { error } = await supabase.from("crm_valores")
    .upsert(filas.map((f) => ({ ...f, registro_id: registroId })), { onConflict: "propiedad_id,registro_id" });
  if (error) throw new Error(`${objeto} se creó, pero no se guardaron sus propiedades: ${error.message}`);
}

export async function crearEmpresa(nombre: string, valores: ValorInicial[] = []): Promise<RefRow> {
  const limpio = nombre.trim();
  if (!limpio) throw new Error("El nombre de la empresa es obligatorio");
  const filas = prepararValores(valores);
  const { data, error } = await supabase.from("crm_empresas").insert({ nombre: limpio })
    .select("id, nombre").single();
  if (error) throw error;
  await guardarValoresIniciales(filas, data.id, "La empresa");
  return data;
}

export interface ValorInicial { propiedadId: string; tipo: TipoPropiedad; valor: ValorEntrada }

export interface NuevoContactoInput {
  nombre: string; email?: string; telefono?: string; empresaId?: string; valores?: ValorInicial[];
}

export async function crearContacto(input: NuevoContactoInput): Promise<RefRow> {
  const nombre = input.nombre.trim();
  if (!nombre) throw new Error("El nombre del contacto es obligatorio");
  const email = input.email?.trim().toLowerCase() || null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("El correo no es válido");
  const filas = prepararValores(input.valores ?? []);
  const { data, error } = await supabase.from("crm_contactos")
    .insert({ nombre, email, telefono: input.telefono?.trim() || null })
    .select("id, nombre").single();
  if (error) throw error;
  if (input.empresaId) {
    const { error: eV } = await supabase.from("crm_empresa_contacto")
      .upsert({ empresa_id: input.empresaId, contacto_id: data.id }, { onConflict: "empresa_id,contacto_id", ignoreDuplicates: true });
    if (eV) throw new Error(`El contacto se creó, pero no se ligó a la empresa: ${eV.message}`);
  }
  await guardarValoresIniciales(filas, data.id, "El contacto");
  return data;
}
