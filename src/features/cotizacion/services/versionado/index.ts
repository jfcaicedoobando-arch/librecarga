/**
 * Servicio: versionado de cotizaciones (Fase 2).
 *
 * Encapsula las RPCs `recotizar_cotizacion`, `aceptar_cotizacion_version` y
 * `obtener_costos_cotizacion_version`. Los costos se validan antes de conciliarlos.
 */
import { CAP_LOTES_DURO, CAP_POSTGREST } from "@/constants/queryCaps";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { esRegistro } from "@/lib/domain/registros";
import { supabase } from "@/integrations/supabase/client";
import {
  CotizacionConEmbarqueError,
  CotizacionYaAceptadaError,
  MotivoRequeridoError,
} from "@/lib/domain/versionadoCotizacion";

export interface CostoVersionado {
  id: string;
  cotizacion_id: string;
  version: number | null;
  concepto: string;
  proveedor: string;
  moneda: string;
  cantidad: number;
  costo_unitario: number;
  costo_total: number;
  precio_venta: number;
  precio_total: number;
}

interface RpcResp<T = unknown> {
  data: T | null;
  error: { message: string; code?: string } | null;
}

type RpcCaller = (fn: string, args: Record<string, unknown>) => Promise<RpcResp>;

function rpc(): RpcCaller {
  // SAFE-CAST: las RPCs nuevas (Fase 2) aún no están en los tipos generados.
  // .bind(supabase) preserva el contexto `this` (de lo contrario el cliente
  // intenta leer `this.rest` y truena con "Cannot read properties of undefined").
  const client = supabase as unknown as { rpc: RpcCaller };
  return client.rpc.bind(supabase);
}

export async function recotizarCotizacion(
  cotizacionId: string,
  motivo: string,
): Promise<{ version_anterior: number; version_nueva: number }> {
  if (!motivo || motivo.trim().length < 5) throw new MotivoRequeridoError();
  const { data, error } = await rpc()("recotizar_cotizacion", {
    p_cotizacion_id: cotizacionId,
    p_motivo: motivo.trim(),
  });
  if (error) {
    if (error.message?.includes("LC_COTIZACION_CON_EMBARQUE")) {
      // Postgres serializa el HINT dentro del mensaje; extraemos el expediente
      // si viene delimitado, y si no dejamos el mensaje "vacío".
      const match = error.message.match(/HINT:\s*([^\n]+)/i);
      const expediente = (match?.[1] ?? "").trim();
      throw new CotizacionConEmbarqueError(expediente);
    }
    // v13.823.346 — la RPC exige estado Aceptada y motivo de 5+ caracteres.
    if (error.message?.includes("LC_RECOTIZAR_ESTADO_INVALIDO")) {
      throw new Error(
        "Sólo una cotización aceptada puede re-cotizarse. Si aún está en captura, edítala directamente.",
      );
    }
    throw new Error(error.message);
  }
  const d = (data ?? {}) as Record<string, unknown>;
  return {
    version_anterior: Number(d.version_anterior ?? 0),
    version_nueva: Number(d.version_nueva ?? 0),
  };
}

export async function aceptarCotizacionVersion(
  cotizacionId: string,
): Promise<{ version_aceptada: number }> {
  const { data, error } = await rpc()("aceptar_cotizacion_version", {
    p_cotizacion_id: cotizacionId,
  });
  if (error) {
    if (error.code === "22023") throw new CotizacionYaAceptadaError(error.message);
    throw new Error(error.message);
  }
  const d = (data ?? {}) as Record<string, unknown>;
  return { version_aceptada: Number(d.version_aceptada ?? 0) };
}

function parseCosto(r: Record<string, unknown>): CostoVersionado {
  return {
    id: String(r.id ?? ""),
    cotizacion_id: String(r.cotizacion_id ?? ""),
    version: r.version == null ? null : Number(r.version),
    concepto: String(r.concepto ?? ""),
    proveedor: String(r.proveedor ?? ""),
    moneda: String(r.moneda ?? "USD"),
    cantidad: Number(r.cantidad ?? 0),
    costo_unitario: Number(r.costo_unitario ?? 0),
    costo_total: Number(r.costo_total ?? r.costo_unitario ?? 0),
    precio_venta: Number(r.precio_venta ?? 0),
    precio_total: Number(r.precio_total ?? r.precio_venta ?? 0),
  };
}

const LECTURA_INCOMPLETA = "No se pudieron verificar todos los costos de la cotización. Vuelve a intentarlo.";

function validarPaginaCostos(filas: unknown[], count: number | null, total: number | undefined, desde: number) {
  if (count == null || !Number.isSafeInteger(count) || count < 0 || count >= CAP_LOTES_DURO ||
      (total !== undefined && count !== total) || !Array.isArray(filas) || filas.length > CAP_POSTGREST ||
      desde + filas.length > count || (filas.length === 0 && desde < count)) {
    throw new Error(LECTURA_INCOMPLETA);
  }
  return count;
}

export async function obtenerCostosCotizacionVersion(
  cotizacionId: string,
  version?: number | null,
): Promise<CostoVersionado[]> {
  const scope = captureAuthOperationScope();
  const costos: CostoVersionado[] = [];
  const ids = new Set<string>();
  let total: number | undefined;
  do {
    const { data, count, error } = await supabase.rpc("obtener_costos_cotizacion_version", {
      p_cotizacion_id: cotizacionId,
      ...(version == null ? {} : { p_version: version }),
    }, { count: "exact" }).range(costos.length, costos.length + CAP_POSTGREST - 1);
    scope.assertCurrent();
    if (error) throw new Error(error.message);
    const filas = data ?? [];
    total = validarPaginaCostos(filas, count, total, costos.length);
    // SETOF jsonb no expone una columna id ordenable. Exigir el recuento
    // exacto de identificadores distintos detecta solapamientos entre páginas.
    for (const fila of filas) {
      if (!esRegistro(fila) || typeof fila.id !== "string" || !fila.id || ids.has(fila.id) ||
          fila.cotizacion_id !== cotizacionId || (fila.version != null && version != null && fila.version !== version)) {
        throw new Error(LECTURA_INCOMPLETA);
      }
      ids.add(fila.id);
      costos.push(parseCosto(fila));
    }
  } while (costos.length < total);
  return costos;
}
