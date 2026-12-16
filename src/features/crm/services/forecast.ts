/**
 * Servicio CRM — Forecast y Reportes. Capa de I/O para `useForecastReportes`.
 * La derivación pura vive en `lib/crm/forecast.ts`.
 */
import { supabase } from "@/integrations/supabase/client";
import { assertNotTruncated } from "@/lib/supabase/assertNotTruncated";
import {
  computeForecast,
  computeReportesCRM,
  type EtapaTipo,
  type ForecastResumen,
  type ReportesCRM,
} from "@/features/crm/domain/forecast";

export type { ForecastResumen, ReportesCRM };

// FIX C3 (S6-07): caps explícitos verificados por assertNotTruncated.
const LIMITE_CRM = 5000;

export async function fetchEtapasAnalitica() {
  const { data, error } = await supabase
    .from("crm_etapas_pipeline")
    .select("id, nombre, tipo")
    .is("deleted_at", null);
  if (error) throw error;
  return data ?? [];
}

type EtapasAnalitica = Awaited<ReturnType<typeof fetchEtapasAnalitica>>;

export async function fetchEtapaTipos(): Promise<Map<string, EtapaTipo>> {
  return new Map((await fetchEtapasAnalitica()).map((e) => [e.id, e.tipo as EtapaTipo]));
}

export async function fetchForecast(desde?: string, hasta?: string, etapas?: Promise<EtapasAnalitica>): Promise<ForecastResumen> {
  let q = supabase
    .from("crm_oportunidades")
    .select("id, monto_estimado, valor_real, probabilidad, fecha_estimada_cierre, fecha_cierre_real, vendedor_email, etapa_id, moneda")
    .is("deleted_at", null);
  // Una sola lectura en paralelo con el catálogo. El dominio escoge la fecha
  // aplicable según la etapa y descarta coincidencias de la otra fecha.
  for (const [operador, fecha] of [["gte", desde], ["lte", hasta]] as const) {
    if (!fecha) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new Error("Fecha de pronóstico inválida");
    q = q.or(`fecha_estimada_cierre.${operador}.${fecha},fecha_cierre_real.${operador}.${fecha}`);
  }
  // Cap defensivo: agregado por org; >5000 oportunidades activas es señal
  // operativa para migrar a RPC con agregación server-side.
  q = q.limit(LIMITE_CRM);
  const [etapasData, { data, error }] = await Promise.all([etapas ?? fetchEtapasAnalitica(), q]);
  const etapaTipos = new Map(etapasData.map((e) => [e.id, e.tipo as EtapaTipo]));
  if (error) throw error;
  return computeForecast(assertNotTruncated(data, LIMITE_CRM, "crm.fetchForecast"), etapaTipos, desde, hasta);
}

export async function fetchReportesCRM(etapas?: Promise<EtapasAnalitica>): Promise<ReportesCRM> {
  // Caps defensivos para agregados por org. >5000 leads/oportunidades activos
  // → migrar a RPC con agregación server-side.
  const [leadsR, opsR, motivosR, etapasR] = await Promise.all([
    supabase.from("crm_leads").select("estado, fuente").is("deleted_at", null).limit(LIMITE_CRM),
    supabase.from("crm_oportunidades").select("motivo_perdida_id, etapa_id").is("deleted_at", null).limit(LIMITE_CRM),
    supabase.from("crm_motivos_perdida").select("id, nombre").is("deleted_at", null),
    etapas ?? fetchEtapasAnalitica(),
  ]);
  if (leadsR.error) throw leadsR.error;
  if (opsR.error) throw opsR.error;
  if (motivosR.error) throw motivosR.error;
  assertNotTruncated(leadsR.data, LIMITE_CRM, "crm.fetchReportes.leads");
  assertNotTruncated(opsR.data, LIMITE_CRM, "crm.fetchReportes.oportunidades");

  const motivoNombre = new Map((motivosR.data ?? []).map((m) => [m.id, m.nombre]));
  const etapaInfo = new Map(
    etapasR.map((e) => [e.id, { nombre: e.nombre, tipo: e.tipo as EtapaTipo }]),
  );

  return computeReportesCRM(
    leadsR.data ?? [],
    opsR.data ?? [],
    etapaInfo,
    motivoNombre,
  );
}
