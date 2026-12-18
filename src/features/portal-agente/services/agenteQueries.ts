/**
 * Queries del Portal del Agente de Carga.
 * Todas pasan por RLS (`current_agente_id`/`current_agente_org`): el agente
 * sólo ve filas que le pertenecen.
 */
import { supabase } from "@/integrations/supabase/client";
import { orIlike } from "@/lib/search/ilike";
import { ESTADOS_ACTIVOS } from "@/lib/domain/embarqueEstados";
import { AUTH_ERROR_MESSAGES } from "@/constants/authMessages";
import { unwrap, unwrapOr } from "@/lib/supabase/response";

export interface AgenteContext {
  agenteId: string;
  organizationId: string;
  organizacionNombre: string;
  proveedorId: string | null;
  agenteNombre: string;
  email: string;
}

/** Contexto completo del agente autenticado vía RPC SECURITY DEFINER
 *  (salta RLS de `costeo_agentes` y `organizations`, a las que el agente
 *  no tiene SELECT directo). */
export async function fetchAgenteContext(userEmail?: string | null): Promise<AgenteContext> {
  // B-078: `getUser()` hace roundtrip a /auth/v1/user y puede resolver sin
  // usuario durante la rehidratación de sesión (o con proxies que reescriben
  // /auth/v1/*) → la query moría con "No autenticado" y los botones de
  // tarifa quedaban muertos. `getSession()` lee la sesión local sin red;
  // el email del AuthContext (patrón B-059) es el último respaldo.
  const { data: { session } } = await supabase.auth.getSession();
  const email = session?.user?.email ?? userEmail ?? null;
  if (!session && !userEmail) throw new Error(AUTH_ERROR_MESSAGES.notAuthenticated);

  const data = await unwrap(supabase.rpc("get_current_agente_context"));

  // SAFE-CAST: la RPC devuelve SETOF con una sola fila o vacío.
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error("Tu usuario aún no está vinculado a un agente. Contacta a operaciones.");

  const r = row as {
    agente_id: string;
    organization_id: string;
    proveedor_id: string | null;
    agente_nombre: string | null;
    organizacion_nombre: string | null;
  };

  return {
    agenteId: r.agente_id,
    organizationId: r.organization_id,
    organizacionNombre: r.organizacion_nombre ?? "Organización",
    proveedorId: r.proveedor_id ?? null,
    agenteNombre: r.agente_nombre ?? "Agente",
    email: email ?? "",
  };
}

export interface AgenteRutaRow {
  id: string;
  organization_id: string;
  activa: boolean;
  puerto_origen_id?: string | null;
  puerto_destino_id?: string | null;
  puerto_origen_nombre?: string;
  puerto_destino_nombre?: string;
  /** Etapa 6 — identidad global del puerto para etiquetas inequívocas. */
  puerto_origen_code?: string | null;
  puerto_origen_country?: string | null;
  puerto_destino_code?: string | null;
  puerto_destino_country?: string | null;
}

/** Lista las rutas activas de la organización del agente vía RPC SECURITY DEFINER
 *  (el agente no tiene SELECT directo sobre `costeo_rutas` por RLS).
 *  Etapa 6: usa `get_agente_rutas_v2`, que además devuelve país y UN/LOCODE. */
export async function fetchAgenteRutas(): Promise<AgenteRutaRow[]> {
  const data = await unwrapOr(supabase.rpc("get_agente_rutas_v2"), []);
  // SAFE-CAST: la RPC devuelve SETOF con el shape declarado por la función.
  const rows = data as Array<{
    id: string;
    organization_id: string;
    activa: boolean;
    puerto_origen_id: string | null;
    puerto_destino_id: string | null;
    puerto_origen_nombre: string | null;
    puerto_destino_nombre: string | null;
    puerto_origen_code: string | null;
    puerto_origen_country: string | null;
    puerto_destino_code: string | null;
    puerto_destino_country: string | null;
  }>;
  return rows.map((r) => ({
    id: r.id,
    organization_id: r.organization_id,
    activa: r.activa,
    puerto_origen_id: r.puerto_origen_id ?? null,
    puerto_destino_id: r.puerto_destino_id ?? null,
    puerto_origen_nombre: r.puerto_origen_nombre ?? undefined,
    puerto_destino_nombre: r.puerto_destino_nombre ?? undefined,
    puerto_origen_code: r.puerto_origen_code ?? null,
    puerto_origen_country: r.puerto_origen_country ?? null,
    puerto_destino_code: r.puerto_destino_code ?? null,
    puerto_destino_country: r.puerto_destino_country ?? null,
  }));
}

export interface AgenteEmbarqueRow {
  id: string;
  expediente: string;
  modo: string;
  tipo: string;
  estado: string;
  fecha_llegada_real: string | null;
  bl_master: string | null;
  puerto_origen: string | null;
  puerto_destino: string | null;
  aeropuerto_origen: string | null;
  aeropuerto_destino: string | null;
  ciudad_origen: string | null;
  ciudad_destino: string | null;
  etd: string | null;
  eta: string | null;
}

const AGENTE_EMBARQUES_SELECT =
  "id, expediente, modo, tipo, estado, fecha_llegada_real, bl_master, puerto_origen, puerto_destino, aeropuerto_origen, aeropuerto_destino, ciudad_origen, ciudad_destino, etd, eta";

/**
 * Tamaño de lote de lectura. NO es un cap: se piden lotes consecutivos hasta
 * recibir uno incompleto, así que el historial siempre llega completo.
 */
const AGENTE_BATCH_SIZE = 1000;

/**
 * Historial de embarques visibles para el agente (filtrado por RLS).
 *
 * Antes terminaba en `.limit(200)`: los embarques 201+ desaparecían sin aviso
 * y el agente creía que su historial acababa ahí. Ahora se leen lotes
 * consecutivos con orden determinista (`etd` desc, nulls last, desempate por
 * `id`) para no omitir ni duplicar filas cuando varias comparten ETD. El error
 * de cualquier lote se propaga: nunca se devuelve un resultado parcial como
 * si fuera completo.
 */
export async function fetchAgenteEmbarques(pagina?: number, filtro = ""): Promise<AgenteEmbarqueRow[]> {
  const acumulado: AgenteEmbarqueRow[] = [];
  const inicio = pagina == null ? 0 : pagina * 50;
  for (let offset = 0; ; offset += AGENTE_BATCH_SIZE) {
    let query = supabase
      .from("embarques")
      .select(AGENTE_EMBARQUES_SELECT)
      .is("deleted_at", null)
      .order("etd", { ascending: false, nullsFirst: false })
      .order("id", { ascending: true });
    if (filtro) query = query.or(orIlike(["expediente", "bl_master"], filtro));
    const { data, error } = await query.range(
      inicio + offset, pagina == null ? offset + AGENTE_BATCH_SIZE - 1 : inicio + 50,
    );
    if (error) throw error;
    // SAFE-CAST: select explícito coincide 1:1 con AgenteEmbarqueRow.
    const lote = (data as unknown as AgenteEmbarqueRow[] | null) ?? [];
    acumulado.push(...lote);
    if (pagina != null || lote.length < AGENTE_BATCH_SIZE) return acumulado;
  }
}

export async function contarEmbarquesActivos() {
  const { error, count } = await supabase.from("embarques").select("id", { count: "exact", head: true })
    .is("deleted_at", null).in("estado", ESTADOS_ACTIVOS);
  if (error) throw error;
  if (count == null) throw new Error("No se obtuvo el conteo de embarques activos");
  return count;
}
