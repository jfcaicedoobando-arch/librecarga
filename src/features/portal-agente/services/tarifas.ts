/**
 * Tarifas del Portal del Agente de Carga.
 * Extraído de `index.ts` para mantener ambos archivos bajo 200 líneas.
 */
import { supabase } from "@/integrations/supabase/client";
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
import type { TramoPeso } from "@/features/costeo/domain/tarifaPorPeso";

export interface AgenteTarifaRow {
  id: string;
  modo?: string;
  ruta_id: string;
  naviera_id: string;
  tipo_contenedor_id: string;
  moneda: string;
  flete_base: number;
  minimo?: number | null;
  tramos?: TramoPeso[];
  vigente_desde: string;
  vigente_hasta: string;
  estado: string;
  estado_aprobacion: string;
  motivo_rechazo: string | null;
  aprobada_en: string | null;
  transit_time_dias: number | null;
  dias_libres_demoras: number;
  notas: string | null;
  aeropuerto_origen?: string | null;
  aeropuerto_destino?: string | null;
  aerolinea?: string | null;
  escalas?: string[] | null;
  origen_cp?: string | null;
  destino_cp?: string | null;
  origen_ciudad?: string | null;
  destino_ciudad?: string | null;
  submodalidad?: string | null;
  tipo_unidad?: string | null;
  agente_nombre: string;
  naviera_nombre: string;
  tipo_contenedor_nombre: string;
  puerto_origen_nombre: string;
  puerto_destino_nombre: string;
  /** Etapa 6 — identidad global del puerto (país + UN/LOCODE), nullable en legacy. */
  puerto_origen_code: string | null;
  puerto_origen_country: string | null;
  puerto_destino_code: string | null;
  puerto_destino_country: string | null;
}

/** Forma cruda del join anidado de `costeo_tarifas` (alias de relaciones). */
type RawTarifaAgente = {
  id: string; modo?: string | null; ruta_id: string | null; naviera_id: string | null; tipo_contenedor_id: string | null;
  moneda: string; flete_base: number; minimo?: number | null;
  vigente_desde: string; vigente_hasta: string; estado: string; estado_aprobacion: string;
  motivo_rechazo: string | null; aprobada_en: string | null;
  transit_time_dias: number | null; dias_libres_demoras: number | null;
  notas: string | null;
  aeropuerto_origen?: string | null; aeropuerto_destino?: string | null; aerolinea?: string | null; escalas?: string[] | null;
  origen_cp?: string | null; destino_cp?: string | null; origen_ciudad?: string | null; destino_ciudad?: string | null;
  submodalidad?: string | null; tipo_unidad?: string | null;
  costeo_tarifa_tramos?: TramoPeso[] | null;
  costeo_agentes?: { nombre?: string } | null;
  navieras?: { name?: string } | null;
  tipos_contenedor?: { name?: string } | null;
  costeo_rutas?: {
    puerto_origen?: { name?: string; code?: string | null; country?: string | null } | null;
    puerto_destino?: { name?: string; code?: string | null; country?: string | null } | null;
  } | null;
};

/** Nombres legibles de las relaciones de una tarifa (guion largo si faltan). */
function nombresRelacionesTarifa(r: RawTarifaAgente) {
  const txt = (v?: string | null) => v ?? "—";
  const opc = (v?: string | null) => v ?? null;
  const o = r.costeo_rutas?.puerto_origen;
  const d = r.costeo_rutas?.puerto_destino;
  return {
    agente_nombre: txt(r.costeo_agentes?.nombre),
    naviera_nombre: txt(r.navieras?.name),
    tipo_contenedor_nombre: txt(r.tipos_contenedor?.name),
    puerto_origen_nombre: txt(o?.name),
    puerto_destino_nombre: txt(d?.name),
    puerto_origen_code: opc(o?.code),
    puerto_origen_country: opc(o?.country),
    puerto_destino_code: opc(d?.code),
    puerto_destino_country: opc(d?.country),
  };
}

function camposMultimodoTarifa(r: RawTarifaAgente) {
  return {
    modo: r.modo ?? "Marítimo",
    minimo: r.minimo != null ? Number(r.minimo) : null,
    aeropuerto_origen: r.aeropuerto_origen ?? null,
    aeropuerto_destino: r.aeropuerto_destino ?? null,
    aerolinea: r.aerolinea ?? null,
    escalas: r.escalas ?? null,
    origen_cp: r.origen_cp ?? null,
    destino_cp: r.destino_cp ?? null,
    origen_ciudad: r.origen_ciudad ?? null,
    destino_ciudad: r.destino_ciudad ?? null,
    submodalidad: r.submodalidad ?? null,
    tipo_unidad: r.tipo_unidad ?? null,
  };
}

/** Lista todas las tarifas del agente autenticado (cualquier estado_aprobacion). */
export async function fetchAgenteTarifas(): Promise<AgenteTarifaRow[]> {
  const data = await leerTodasLasPaginas("agente.tarifas", (desde, hasta) =>
    supabase
      .from("costeo_tarifas")
      .select(`
      id, modo, ruta_id, naviera_id, tipo_contenedor_id, moneda, flete_base, minimo,
      vigente_desde, vigente_hasta, estado, estado_aprobacion,
      motivo_rechazo, aprobada_en,
      transit_time_dias, dias_libres_demoras, notas,
      aeropuerto_origen, aeropuerto_destino, aerolinea, escalas,
      origen_cp, destino_cp, origen_ciudad, destino_ciudad, submodalidad, tipo_unidad,
      costeo_tarifa_tramos(desde_kg, precio),
      costeo_agentes:agente_id(nombre),
      navieras:naviera_id(name),
      tipos_contenedor:tipo_contenedor_id(name),
      costeo_rutas:ruta_id(
        puerto_origen:puertos!costeo_rutas_puerto_origen_id_fkey(name, code, country),
        puerto_destino:puertos!costeo_rutas_puerto_destino_id_fkey(name, code, country)
      )
    `)
      .order("vigente_desde", { ascending: false })
      .order("id").range(desde, hasta),
  );
  // SAFE-CAST: alias de relaciones — el cliente generado infiere never en joins anidados.
  return ((data ?? []) as unknown as RawTarifaAgente[]).map((r) => ({
    id: r.id,
    ruta_id: r.ruta_id ?? "",
    naviera_id: r.naviera_id ?? "",
    tipo_contenedor_id: r.tipo_contenedor_id ?? "",
    moneda: r.moneda,
    flete_base: Number(r.flete_base) || 0,
    tramos: (r.costeo_tarifa_tramos ?? [])
      .map(({ desde_kg, precio }) => ({ desde_kg: Number(desde_kg), precio: Number(precio) }))
      .sort((a, b) => a.desde_kg - b.desde_kg),
    vigente_desde: r.vigente_desde,
    vigente_hasta: r.vigente_hasta,
    estado: r.estado,
    estado_aprobacion: r.estado_aprobacion,
    motivo_rechazo: r.motivo_rechazo,
    aprobada_en: r.aprobada_en,
    transit_time_dias: r.transit_time_dias ?? null,
    dias_libres_demoras: Number(r.dias_libres_demoras) || 0,
    notas: r.notas ?? null,
    ...camposMultimodoTarifa(r),
    ...nombresRelacionesTarifa(r),
  }));
}
