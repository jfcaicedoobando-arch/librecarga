import { supabase } from "@/integrations/supabase/client";
import { montoVisibleOportunidad } from "@/features/crm/domain/criterios";
import { assertNotTruncated } from "@/lib/supabase/assertNotTruncated";

// FIX C3 (S6-08): cap explícito verificado por assertNotTruncated.
const LIMITE_OPS_MES = 5000;

export interface LeaderboardRow {
  vendedor: string;
  /** Nunca se mezclan monedas: cada fila representa un vendedor+moneda. */
  moneda: string;
  cuota: number;
  cerrado: number;
  avance: number;
}

export interface LeaderboardRawData {
  cuotas: Array<{ vendedor_email: string | null; cuota_monto: number | null; moneda?: string | null }>;
  ops: Array<{
    vendedor_email: string | null;
    valor_real: number | null;
    monto_estimado: number | null;
    etapa_id: string;
    moneda?: string | null;
  }>;
  etapas: Array<{ id: string; tipo: string }>;
}

export async function fetchLeaderboardRaw(
  anio: number,
  mes: number,
  inicioMesISO: string,
  finMesISO: string,
): Promise<LeaderboardRawData> {
  const [cuotasR, opsR, etapasR] = await Promise.all([
    supabase
      .from("crm_cuotas_vendedor")
      .select("vendedor_email, cuota_monto, moneda, anio, mes")
      .eq("anio", anio)
      .eq("mes", mes),
    supabase
      .from("crm_oportunidades")
      .select("vendedor_email, valor_real, monto_estimado, moneda, etapa_id, fecha_cierre_real")
      .is("deleted_at", null)
      .not("fecha_cierre_real", "is", null)
      .gte("fecha_cierre_real", inicioMesISO)
      // FIX-3 (auditoría): límite superior EXCLUSIVO — sin esto se colaban
      // cierres con fecha futura en el leaderboard del mes en curso.
      .lt("fecha_cierre_real", finMesISO)
      .limit(LIMITE_OPS_MES), // defensivo: oportunidades cerradas del mes por org
    supabase.from("crm_etapas_pipeline").select("id, tipo").is("deleted_at", null),
  ]);
  if (cuotasR.error) throw cuotasR.error;
  if (opsR.error) throw opsR.error;
  if (etapasR.error) throw etapasR.error;
  assertNotTruncated(opsR.data, LIMITE_OPS_MES, "crm.leaderboard.oportunidades");
  return {
    cuotas: (cuotasR.data ?? []) as LeaderboardRawData["cuotas"],
    ops: (opsR.data ?? []) as LeaderboardRawData["ops"],
    etapas: (etapasR.data ?? []) as LeaderboardRawData["etapas"],
  };
}

/**
 * Lógica pura, testeable: agrega cuotas/ops por vendedor y moneda (sin
 * mezclar monedas distintas: no hay TC histórico canónico) y calcula avance.
 */
export function computeLeaderboard(raw: LeaderboardRawData): LeaderboardRow[] {
  const tipoEtapa = new Map(raw.etapas.map((e) => [e.id, e.tipo]));
  const porVendedor = new Map<string, Map<string, { cuota: number; cerrado: number }>>();
  const obtener = (vendedor: string, moneda: string) => {
    let porMoneda = porVendedor.get(vendedor);
    if (!porMoneda) {
      porMoneda = new Map();
      porVendedor.set(vendedor, porMoneda);
    }
    let entry = porMoneda.get(moneda);
    if (!entry) {
      entry = { cuota: 0, cerrado: 0 };
      porMoneda.set(moneda, entry);
    }
    return entry;
  };
  for (const o of raw.ops) {
    if (tipoEtapa.get(o.etapa_id) !== "ganada") continue;
    const entry = obtener(o.vendedor_email || "Sin asignar", o.moneda || "MXN");
    entry.cerrado += montoVisibleOportunidad(o);
  }
  for (const c of raw.cuotas) {
    const entry = obtener(c.vendedor_email || "Sin asignar", c.moneda || "MXN");
    entry.cuota += Number(c.cuota_monto ?? 0);
  }
  const filas: LeaderboardRow[] = [];
  for (const [vendedor, porMoneda] of porVendedor) {
    for (const [moneda, { cuota, cerrado }] of porMoneda) {
      const avance = cuota > 0 ? Math.min(100, Math.round((cerrado / cuota) * 100)) : 0;
      filas.push({ vendedor, moneda, cuota, cerrado, avance });
    }
  }
  return filas.sort((a, b) => a.moneda.localeCompare(b.moneda) || b.cerrado - a.cerrado);
}
