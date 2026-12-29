/**
 * Servicio del historial de Tipo de Cambio DOF (`tipos_cambio_dof`).
 * Alimentado a diario por el cron `tc-dof-diario`; permite consulta y
 * captura manual (RPC `tc_dof_upsert_manual`, sólo roles administrativos).
 */
import { fetchExchangeRates } from "./exchangeRates";
import { supabase } from "@/integrations/supabase/client";
import { unwrapOr, run } from "@/lib/supabase/response";
import { registrarActividad } from "@/services/bitacora/registrar";

export interface TipoCambioDof {
  /** Día de aplicación en México. */
  fecha: string;
  fecha_publicacion_usd?: string | null;
  usd_mxn: number;
  eur_mxn: number | null;
  fuente: string;
  origen: string;
  updated_at: string;
}

const COLUMNAS = "fecha, fecha_publicacion_usd, usd_mxn, eur_mxn, fuente, origen, updated_at";

/** Últimos N registros del historial, del más reciente al más antiguo. */
export async function fetchHistorialTcDof(limite = 60, hasta?: string): Promise<TipoCambioDof[]> {
  const base = supabase.from("tipos_cambio_dof").select(COLUMNAS);
  const query = (hasta ? base.lte("fecha", hasta) : base)
    .order("fecha", { ascending: false })
    .limit(Math.min(Math.max(limite, 1), 365));
  const rows = await unwrapOr(query, []);
  return rows ?? [];
}

/** TC DOF vigente en una fecha (`exacto: false` = último registro anterior). */
export interface TcDofVigente {
  usdMxn: number;
  eurMxn: number | null;
  /** Fecha de aplicación del registro (ISO `YYYY-MM-DD`). */
  fecha: string;
  exacto: boolean;
  publicacionUsd?: string;
  fuente?: string;
}

export type UsoTc = "operativo" | "fiscal";

/** La edge exige coincidencia exacta en el catálogo y consulta SIDOF si falta. */
async function consultarTcFiscal(fecha: string): Promise<TcDofVigente | null> {
  const r = await fetchExchangeRates(fecha);
  if (r.esFallback || !Number.isFinite(r.usdMxn) || r.usdMxn <= 0) return null;
  return {
    fecha, exacto: true, usdMxn: r.usdMxn,
    eurMxn: !r.eurEsFallback && Number.isFinite(r.eurMxn) && r.eurMxn > 0 ? r.eurMxn : null,
    publicacionUsd: r.fechaAplicada, fuente: r.fuente,
  };
}

/**
 * El catálogo ya resolvió la publicación anterior. Incluye la fila del
 * día de la operación, también en fines de semana y días inhábiles.
 */
export async function fetchTcDofPorFecha(fecha: string, uso: UsoTc = "operativo"): Promise<TcDofVigente | null> {
  if (uso === "fiscal") return consultarTcFiscal(fecha);
  const query = supabase
    .from("tipos_cambio_dof")
    .select(COLUMNAS)
    .lte("fecha", fecha)
    .order("fecha", { ascending: false })
    .limit(1);
  const rows = await unwrapOr(query, []);
  const fila = (rows ?? [])[0] as TipoCambioDof | undefined;
  if (!fila || !(Number(fila.usd_mxn) > 0)) return null;
  return {
    usdMxn: Number(fila.usd_mxn),
    eurMxn: fila.eur_mxn == null ? null : Number(fila.eur_mxn),
    fecha: fila.fecha,
    exacto: fila.fecha === fecha,
  };
}


/** Alta/corrección manual de un día (requiere rol administrativo o contador). */
export async function upsertTcDofManual(input: {
  fecha: string;
  usdMxn: number;
  eurMxn?: number | null;
}): Promise<void> {
  await run(
    supabase.rpc("tc_dof_upsert_manual", {
      _fecha: input.fecha,
      _usd: input.usdMxn,
      _eur: input.eurMxn ?? undefined,
    }),
  );
  await registrarActividad({
    modulo: "catalogos",
    accion: "Capturó tipo de cambio DOF manual",
    entidadId: input.fecha,
    entidadNombre: input.fecha,
    detalles: { usdMxn: input.usdMxn, eurMxn: input.eurMxn ?? null },
  });
}
