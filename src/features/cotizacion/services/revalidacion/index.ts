/**
 * Servicio: revalidación de tarifa cotización → embarque (Fase 1).
 *
 * Encapsula las 3 RPCs nuevas (`revalidar_tarifa_cotizacion`,
 * `solicitar_reaprobacion_tarifa`, `resolver_reaprobacion_tarifa`) y traduce
 * el JSON crudo de Supabase a tipos de dominio.
 */
import { tcEmbarque } from "../tcEmbarque";
import { supabase } from "@/integrations/supabase/client";
import type {
  ResultadoRevalidacion,
  CambioTarifa,
  SeveridadRevalidacion,
  DecisionTarifa,
} from "@/features/cotizacion/domain/revalidacionTarifa";

function parseResultado(raw: unknown): ResultadoRevalidacion {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("No se pudo interpretar la revalidación de la tarifa. Inténtalo de nuevo.");
  }
  const r = raw as Record<string, unknown>;
  if (
    r.severidad !== "sin_cambios" &&
    r.severidad !== "informativa" &&
    r.severidad !== "bloqueante"
  ) {
    throw new Error("La revalidación de la tarifa devolvió un estado desconocido. Inténtalo de nuevo.");
  }
  if (!Array.isArray(r.cambios)) {
    throw new Error("La revalidación de la tarifa devolvió cambios incompletos. Inténtalo de nuevo.");
  }
  const cambiosRaw = r.cambios;
  const cambios: CambioTarifa[] = cambiosRaw.map((c) => {
    const x = c as Record<string, unknown>;
    return {
      concepto: String(x.concepto ?? ""),
      moneda: (x.moneda === "MXN" ? "MXN" : "USD") as "USD" | "MXN",
      monto_anterior: Number(x.monto_anterior ?? 0),
      monto_actual: x.monto_actual == null ? null : Number(x.monto_actual),
      delta_abs: x.delta_abs == null ? null : Number(x.delta_abs),
      delta_pct: x.delta_pct == null ? null : Number(x.delta_pct),
      motivo: x.motivo === "eliminado" ? "eliminado" : undefined,
    };
  });
  const severidad = r.severidad as SeveridadRevalidacion;
  return {
    tarifa_vigente: Boolean(r.tarifa_vigente),
    agente_sin_cupo: Boolean(r.agente_sin_cupo),
    severidad,
    cambios,
    umbral_pct: Number(r.umbral_pct ?? 5),
    max_delta_pct: Number(r.max_delta_pct ?? 0),
    tarifa_id_vigente: (r.tarifa_id_vigente as string | null) ?? null,
    motivo: r.motivo as string | undefined,
    // R201-COT-02: estado de re-aprobación de ventas.
    estado_revalidacion: (r.estado_revalidacion as string | null) ?? null,
    reaprobacion_vigente: r.reaprobacion_vigente === true,
  };
}

export async function revalidarTarifa(cotizacionId: string, verificarTc = false): Promise<ResultadoRevalidacion> {
  if (verificarTc && await tcEmbarque(cotizacionId)) throw new Error("LC_COT_TC_REQUERIDO");
  // SAFE-CAST: la RPC no está aún en los tipos generados — el contrato lo valida parseResultado().
  const { data, error } = await (supabase.rpc as unknown as (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message: string } | null }>)(
    "revalidar_tarifa_cotizacion",
    { p_cotizacion_id: cotizacionId },
  );
  if (error) throw new Error(error.message);
  return parseResultado(data);
}

export async function solicitarReaprobacionVentas(
  cotizacionId: string,
  deltaJsonb: unknown,
): Promise<void> {
  // SAFE-CAST: RPC nueva, validada por el handler de error.
  const { error } = await (supabase.rpc as unknown as (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{ error: { message: string } | null }>)(
    "solicitar_reaprobacion_tarifa",
    { p_cotizacion_id: cotizacionId, p_delta_jsonb: deltaJsonb },
  );
  if (error) throw new Error(error.message);
}

export type DecisionReaprobacion = "reaprobada" | "rechazada" | "recotizada";

export async function resolverReaprobacion(
  cotizacionId: string,
  decision: DecisionReaprobacion,
): Promise<void> {
  // SAFE-CAST: RPC nueva.
  const { error } = await (supabase.rpc as unknown as (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{ error: { message: string } | null }>)(
    "resolver_reaprobacion_tarifa",
    { p_cotizacion_id: cotizacionId, p_decision: decision },
  );
  if (error) throw new Error(error.message);
}

/**
 * Crea el embarque borrador con la decisión tomada (sin_cambios | refrescada |
 * mantenida_por_operaciones | reaprobada_ventas | sustituida).
 */
export async function crearEmbarqueBorradorConDecision(
  cotizacionId: string,
  decision: DecisionTarifa,
  tarifaIdAplicada: string | null,
  deltaJsonb: unknown,
): Promise<string> {
  // SAFE-CAST: nueva sobrecarga de la RPC con 4 args.
  const { data, error } = await (supabase.rpc as unknown as (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message: string } | null }>)(
    "crear_embarque_borrador_desde_cotizacion",
    {
      p_cotizacion_id: cotizacionId,
      p_decision: decision,
      p_tarifa_id_aplicada: tarifaIdAplicada,
      p_delta_jsonb: deltaJsonb,
    },
  );
  if (error) throw Object.assign(new Error(error.message), error);
  if (!data) throw new Error("La función no devolvió un embarque");
  return data as string;
}
