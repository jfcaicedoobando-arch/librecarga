/**
 * Conciliación cotizado vs real por embarque (Fase 2) — capa Supabase.
 * Lógica pura en `./reconciliacionCostos.helpers` (matemática + clasificación).
 */
import { supabase } from "@/integrations/supabase/client";
import { chunkIds } from "@/lib/supabase/chunkedIn";
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
import { CAP_LOTES_DURO } from "@/constants/queryCaps";
import { ResultadoTruncadoError } from "@/lib/supabase/assertNotTruncated";
import {
  fetchFacturasCabeceraEmbarque,
  fetchIdsFacturasConAsignacion,
  fetchSaldosFacturasReconciliacion,
  fetchVinculosReconciliacion,
  type FacturaCabeceraRow,
  type SaldoFacturaReconciliacion,
} from "./reconciliacionCostos.lecturas";
import { contarPartidasHuerfanas, type PartidaParaHuerfanas } from "./reconciliacionCostos.huerfanas";
import {
  buildFilasReconciliacion,
  calcularDesviacionPct,
  type CCRow,
  type FilaReconciliacion,
} from "./reconciliacionCostos.helpers";

export * from "./reconciliacionCostos.helpers";

export function buildFilasCabeceraSinAsignar(
  facturas: readonly FacturaCabeceraRow[],
  idsAsignadas: ReadonlySet<string>,
  embarqueId: string,
  saldos?: ReadonlyMap<string, SaldoFacturaReconciliacion>,
): FilaReconciliacion[] {
  const out: FilaReconciliacion[] = [];
  for (const pf of facturas) {
    if (idsAsignadas.has(pf.id)) continue;
    const real = Number(pf.subtotal ?? 0);
    if (!(real > 0)) continue;
    const moneda = (pf.moneda ?? "MXN").trim().toUpperCase() || "MXN";
    const folio = pf.folio_interno ?? pf.folio_proveedor;
    const s = saldos?.get(pf.id);
    out.push({
      concepto_costo_id: `factura-cabecera-${pf.id}`,
      embarque_id: embarqueId,
      proveedor_id: pf.proveedor_id,
      concepto: `Factura ${folio} (sin concepto asignado)`,
      proveedor_nombre: pf.proveedor_nombre ?? "Sin proveedor",
      moneda,
      cotizado: 0,
      real_facturado: real,
      diferencia: real,
      desviacion_pct: calcularDesviacionPct(0, real),
      estado_liquidacion: pf.estado ?? "Pendiente",
      estatus_renglon: "excedente",
      facturas: [
        {
          proveedor_factura_id: pf.id,
          folio_interno: pf.folio_interno,
          folio_proveedor: pf.folio_proveedor,
          fecha_emision: pf.fecha_emision,
          fecha_vencimiento: pf.fecha_vencimiento,
          estatus_pago: pf.estado,
          descripcion: null,
          monto: real,
          monto_original: real,
          moneda,
          excluida: false,
          motivo_exclusion: null,
          ...(s ? { pagado: s.pagado, notas_credito: s.notas_credito, saldo: s.saldo } : {}),
        },
      ],
      vinculos_excluidos: 0,
      ajuste_presupuestario: false,
    });
  }
  return out;
}

export async function fetchReconciliacionEmbarque(
  embarqueId: string,
): Promise<FilaReconciliacion[]> {
  if (!embarqueId) return [];
  const [cc, facturasCabecera] = await Promise.all([
    leerTodasLasPaginas("embarques.costosReconciliacion", (ini, fin) => supabase
      .from("conceptos_costo")
      .select("id, embarque_id, concepto, proveedor_nombre, moneda, monto, origen, cotizacion_costo_origen_id, estado_liquidacion")
      .eq("embarque_id", embarqueId)
      .is("deleted_at", null)
      .order("id").range(ini, fin)),
    fetchFacturasCabeceraEmbarque(embarqueId),
  ]);
  // SAFE-CAST: shape modelado por CCRow a partir del select explícito de columnas arriba.
  const conceptos = (cc ?? []) as unknown as CCRow[];
  const ids = conceptos.map((c) => c.id);
  const [pfc, idsAsignadas] = await Promise.all([
    ids.length > 0 ? fetchVinculosReconciliacion(ids) : Promise.resolve([]),
    facturasCabecera.length > 0
      ? fetchIdsFacturasConAsignacion(facturasCabecera.map((f) => f.id))
      : Promise.resolve(new Set<string>()),
  ]);
  const facturaIds = [
    ...pfc.map((v) => v.proveedor_facturas?.id).filter((x): x is string => Boolean(x)),
    ...facturasCabecera.map((f) => f.id).filter(Boolean),
  ];
  const saldos = facturaIds.length > 0
    ? await fetchSaldosFacturasReconciliacion(facturaIds)
    : new Map<string, SaldoFacturaReconciliacion>();
  const filasConceptos = conceptos.length > 0 ? buildFilasReconciliacion(conceptos, pfc, saldos) : [];
  const filasCabecera = buildFilasCabeceraSinAsignar(facturasCabecera, idsAsignadas, embarqueId, saldos);
  return [...filasConceptos, ...filasCabecera];
}

/**
 * Cuenta partidas de proveedor "huérfanas" para un embarque: PFC ligadas a
 * una factura vigente de este embarque sin vínculo operativo válido. Una línea
 * fiscal NULL es legítima si su factura tiene un costo activo vinculado aquí.
 * Los vínculos a otro embarque, eliminados o invisibles sí son huérfanos.
 */
export async function fetchPartidasHuerfanasCount(embarqueId: string): Promise<number> {
  if (!embarqueId) return 0;
  const facturas = await leerTodasLasPaginas("embarques.facturasParaHuerfanas", (ini, fin) => supabase
    .from("proveedor_facturas")
    .select("id")
    .eq("embarque_id", embarqueId)
    .is("deleted_at", null)
    .neq("estado", "Cancelada")
    .neq("estado_aprobacion", "rechazada")
    .order("id").range(ini, fin));
  const fids = (facturas ?? []).map((f) => f.id).filter((x): x is string => Boolean(x));
  if (fids.length === 0) return 0;

  const rows: PartidaParaHuerfanas[] = [];
  for (const lote of chunkIds(fids)) {
    const data = await leerTodasLasPaginas("embarques.partidasParaHuerfanas", (ini, fin) => supabase
      .from("proveedor_facturas_conceptos")
      .select("proveedor_factura_id, concepto_costo_id, conceptos_costo!proveedor_facturas_conceptos_concepto_costo_id_fkey(embarque_id, deleted_at, origen)")
      .in("proveedor_factura_id", lote)
      .order("id").range(ini, fin));
    // SAFE-CAST: columnas y embed corresponden a PartidaParaHuerfanas.
    rows.push(...data as unknown as PartidaParaHuerfanas[]);
    if (rows.length >= CAP_LOTES_DURO) throw new ResultadoTruncadoError("embarques.partidasParaHuerfanas", CAP_LOTES_DURO);
  }
  return contarPartidasHuerfanas(rows, embarqueId);
}
