/**
 * Servicio de bitácora de actividad: lectura paginada e inserción.
 * Encapsula la tabla `bitacora_actividad` para que los hooks no manejen SQL.
 */
import { supabase } from "@/integrations/supabase/client";
import type { Json, Tables } from "@/integrations/supabase/types";
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
import { fetchInChunks } from "@/lib/supabase/chunkedIn";

export type { EntradaBitacora, FiltrosBitacora, CursorBitacora } from "@/types/bitacora";
import type { CursorBitacora, EntradaBitacora, FiltrosBitacora } from "@/types/bitacora";

const BITACORA_COLUMNS =
  "id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles, created_at" as const;

function mapearEntrada(fila: Pick<Tables<"bitacora_actividad">, keyof EntradaBitacora>): EntradaBitacora {
  const { detalles } = fila;
  return {
    ...fila,
    detalles: detalles && typeof detalles === "object" && !Array.isArray(detalles) ? detalles : {},
  };
}

async function leerHistorialPagoProveedor(facturaId: string, organizationId: string) {
  const base = () => supabase.from("bitacora_actividad").select(BITACORA_COLUMNS)
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false }).order("id", { ascending: false });
  const [manuales, programados, pagos] = await Promise.all([
    leerTodasLasPaginas("bitacora.pagosProveedor", (inicio, fin) => base()
      .eq("modulo", "cxp").eq("entidad_id", facturaId)
      .in("accion", ["pagar", "editar_pago", "eliminar_pago"]).range(inicio, fin), { lote: 50 }),
    leerTodasLasPaginas("bitacora.pagosProgramados", (inicio, fin) => base()
      .eq("modulo", "tesoreria").eq("detalles->>factura_id", facturaId)
      .eq("accion", "Ejecutó pago programado").range(inicio, fin), { lote: 50 }),
    leerTodasLasPaginas("bitacora.idsPagosProveedor", (inicio, fin) => supabase.from("pagos_proveedor")
      .select("id") // SOFT-DELETE-OK: La bitácora conserva correcciones de pagos dados de baja, sólo lee IDs de la factura.
      .eq("organization_id", organizationId).eq("proveedor_factura_id", facturaId)
      .order("id").range(inicio, fin)),
  ]);
  // Las correcciones se registran contra el pago, incluso si luego se da de baja.
  const correcciones = await fetchInChunks(pagos.map(({ id }) => id), ids =>
    leerTodasLasPaginas("bitacora.correccionesPagoProveedor", (inicio, fin) => base()
      .eq("modulo", "tesoreria").eq("accion", "corregir_pago_proveedor")
      .in("entidad_id", ids).range(inicio, fin), { lote: 50 }));
  const pagosVistos = new Set<string>();
  const unicos = programados.reverse().filter(({ entidad_id }) => {
    if (!entidad_id) return true;
    if (pagosVistos.has(entidad_id)) return false;
    pagosVistos.add(entidad_id);
    return true;
  });
  const datos = [
    ...manuales,
    ...unicos.map((fila) => ({ ...fila, accion: "pagar" })),
    ...correcciones,
  ].map(mapearEntrada);
  return { datos, total: datos.length, cursorSiguiente: null };
}

/** Aplica los filtros opcionales de la bitácora (extraído por complejidad). */
function aplicarFiltrosBitacora<Q extends {
  neq: (c: string, v: string) => Q;
  eq: (c: string, v: string) => Q;
  gte: (c: string, v: string) => Q;
  lte: (c: string, v: string) => Q;
  in: (c: string, v: string[]) => Q;
}>(query: Q, f: FiltrosBitacora & { excluirLogin: boolean }): Q {
  let q = query;
  if (f.excluirLogin) q = q.neq("accion", "login");
  if (f.modulo) q = q.eq("modulo", f.modulo);
  if (f.usuarioId) q = q.eq("usuario_id", f.usuarioId);
  if (f.entidadId) q = q.eq("entidad_id", f.entidadId);
  if (f.fechaDesde) q = q.gte("created_at", f.fechaDesde);
  if (f.fechaHasta) q = q.lte("created_at", f.fechaHasta);
  if (f.acciones && f.acciones.length > 0) q = q.in("accion", f.acciones);
  // R6-FIX3: la RLS ya permite leer la org completa; el filtro explícito evita
  // mezclar organizaciones cuando el usuario pertenece a varias.
  if (f.organizationId) q = q.eq("organization_id", f.organizationId);
  return q;
}

export async function fetchBitacora(filtros: FiltrosBitacora = {}): Promise<{
  datos: EntradaBitacora[];
  total: number;
  /** QA B-27: cursor de la última fila; sirve para pedir la página siguiente. */
  cursorSiguiente: CursorBitacora | null;
}> {
  if (filtros.historialPagoProveedor) {
    if (!filtros.entidadId || !filtros.organizationId) throw new Error("Falta la factura o la empresa activa.");
    return leerHistorialPagoProveedor(filtros.entidadId, filtros.organizationId);
  }
  const {
    limite = 50,
    pagina = 0,
    modulo,
    usuarioId,
    entidadId,
    fechaDesde,
    fechaHasta,
    excluirLogin = true,
    organizationId,
    cursor,
  } = filtros;

  // Perf (asesor BD 2026-08-07): `count: "exact"` obligaba a contar TODA la
  // tabla en cada página (máx 3.8 s). `"estimated"` devuelve el conteo exacto
  // mientras la tabla es chica y cae al estimado del planner cuando crece.
  // QA B-27: keyset `(created_at, id)` cuando hay cursor; `range` (offset) sólo
  // como respaldo para saltos de página arbitrarios.
  let query = supabase
    .from("bitacora_actividad")
    .select(BITACORA_COLUMNS, { count: "estimated" })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });

  query = cursor
    ? query
        .or(
          `created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`,
        )
        .limit(limite)
    : query.range(pagina * limite, (pagina + 1) * limite - 1);

  const { acciones } = filtros;
  query = aplicarFiltrosBitacora(query, {
    excluirLogin, modulo, usuarioId, entidadId, fechaDesde, fechaHasta, acciones, organizationId,
  });

  const { data, error, count } = await query;
  if (error) throw error;
  const datos = (data ?? []).map(mapearEntrada);
  const ultima = datos.length > 0 ? datos[datos.length - 1] : null;
  return {
    datos,
    total: count ?? 0,
    cursorSiguiente: ultima ? { createdAt: ultima.created_at, id: ultima.id } : null,
  };
}

export async function insertBitacora(entrada: {
  usuarioId: string;
  usuarioEmail: string;
  accion: string;
  modulo: string;
  entidadId?: string | null;
  entidadNombre?: string;
  detalles?: Record<string, unknown>;
  authScope?: { isCurrent: () => boolean; organizationId?: string | null };
}): Promise<void> {
  if (entrada.authScope && !entrada.authScope.isCurrent()) return;
  // DEFECTO 8: el INSERT directo está REVOKE; la RPC ignora cualquier
  // usuario_id/email que se le mande y usa siempre el del servidor.
  void entrada.usuarioId;
  void entrada.usuarioEmail;
  const { error } = await supabase.rpc("registrar_bitacora", {
    ...(entrada.authScope?.organizationId ? { p_organization_id: entrada.authScope.organizationId } : {}),
    p_modulo: entrada.modulo,
    p_accion: entrada.accion,
    p_entidad_id: entrada.entidadId ?? undefined,
    p_entidad_nombre: entrada.entidadNombre ?? "",
    p_detalles: (entrada.detalles ?? {}) as Json,
  });
  if (error) throw error;
}
