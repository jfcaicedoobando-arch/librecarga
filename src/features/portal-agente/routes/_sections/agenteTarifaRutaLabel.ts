import type { AgenteTarifaRow } from "@/features/portal-agente/services";
import type { TarifaRecargoInput } from "@/features/costeo/services/tarifas";
import type { TarifaMultimodoForm } from "@/features/costeo/domain/tarifaMultimodo";
import type { fetchRecargosDeTarifa } from "@/features/costeo/services/topTarifas";
import { destinoDe, etiquetaRutaCompleta, origenDe } from "@/features/costeo";
import { tipoAvionTarifa } from "@/features/costeo/domain/tipoAvionTarifa";

function rutaMultimodoInitial(t: AgenteTarifaRow, esTerrestre: boolean) {
  if (esTerrestre) {
    return {
      origen: t.origen_ciudad ?? t.origen_cp ?? "",
      destino: t.destino_ciudad ?? t.destino_cp ?? "",
      tipo_aeronave: null,
    };
  }
  return {
    origen: t.aeropuerto_origen ?? "",
    destino: t.aeropuerto_destino ?? "",
    tipo_aeronave: tipoAvionTarifa(t.notas),
  };
}

export function toMultimodoInitial(t: AgenteTarifaRow) {
  const esTerrestre = t.modo === "Terrestre";
  return {
    modo: esTerrestre ? "Terrestre" : "Aéreo",
    moneda: t.moneda === "MXN" ? "MXN" : "USD",
    ...rutaMultimodoInitial(t, esTerrestre),
    aerolinea: t.aerolinea ?? "",
    escalas: t.escalas?.join(", ") ?? "",
    submodalidad: t.submodalidad ?? "",
    tipo_unidad: t.tipo_unidad ?? "",
    flete_base: Number(t.flete_base) || 0,
    minimo: t.minimo ?? null,
    vigente_desde: t.vigente_desde,
    vigente_hasta: t.vigente_hasta,
    transit_time_dias: t.transit_time_dias ?? null,
    tramos: (t.tramos ?? []).map(({ desde_kg, precio }) => ({ desde_kg, precio })),
  } satisfies Partial<TarifaMultimodoForm>;
}

export function recargosInicialesAgente(
  rows: Awaited<ReturnType<typeof fetchRecargosDeTarifa>>,
  conservarId: boolean,
): TarifaRecargoInput[] {
  return rows.map((r) => ({
    ...(conservarId ? { id: r.id } : {}),
    concepto: r.concepto,
    lado: r.lado === "origen" || r.lado === "destino" ? r.lado : undefined,
    monto: Number(r.monto),
    ...(r.minimo != null ? { minimo: Number(r.minimo) } : {}),
    ...(r.proveedor != null ? { proveedor: r.proveedor } : {}),
    ...(r.ambito != null ? { ambito: r.ambito } : {}),
    ...(r.aplica_impuesto != null ? { aplica_impuesto: r.aplica_impuesto } : {}),
    moneda: r.moneda ?? "USD",
    incluido_en_total: r.incluido_en_total ?? true,
    base: r.base === "por_embarque" ? "por_embarque" : "por_unidad",
  }));
}

/**
 * Etiqueta inequívoca de ruta para tarifas marítimas, aéreas o terrestres.
 */
export function etiquetaRutaTarifa(t: AgenteTarifaRow): string {
  if (t.modo === "Aéreo") return `${t.aeropuerto_origen ?? "—"} → ${t.aeropuerto_destino ?? "—"}`;
  if (t.modo === "Terrestre") {
    const origen = t.origen_ciudad ?? t.origen_cp ?? "—";
    const destino = t.destino_ciudad ?? t.destino_cp ?? "—";
    return `${origen} → ${destino}`;
  }
  return etiquetaRutaCompleta(origenDe(t), destinoDe(t));
}

export function etiquetaCarrierTarifa(t: AgenteTarifaRow): string {
  if (t.modo === "Aéreo") return t.aerolinea || "Aéreo";
  if (t.modo === "Terrestre") return t.submodalidad || "Terrestre";
  return t.naviera_nombre;
}

export function etiquetaUnidadTarifa(t: AgenteTarifaRow): string {
  if (t.modo === "Aéreo") {
    const avion = tipoAvionTarifa(t.notas);
    return avion ? `Por kg · ${avion}` : "Por kg";
  }
  if (t.modo === "Terrestre") return t.tipo_unidad || t.submodalidad || "Viaje";
  return t.tipo_contenedor_nombre;
}
