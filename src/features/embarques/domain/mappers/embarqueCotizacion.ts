/** Vinculación y desvinculación de cotizaciones: carga, ruta, contenedores y opcionales. */

import { resumenDimensionesAereas } from "@/features/cotizacion/domain/medidasAereas";
import type { DimensionAerea } from "@/features/cotizacion/types";
import type { EmbarqueFormValues } from "./embarqueFromDb";
import {
  crearContenedorVacio,
  type ContenedorBorrador,
} from "@/features/embarques/types/contenedor";

export interface CotizacionParaVincular {
  cliente_id: string | null;
  modo: string;
  tipo: string;
  incoterm: string;
  descripcion_mercancia: string;
  tipo_carga: string;
  tipo_contenedor: string | null;
  peso_kg: number;
  peso_fisico_kg?: number | null;
  dimensiones_aereas?: DimensionAerea[];
  volumen_m3: number;
  piezas: number;
  origen: string;
  destino: string;
  /** Etapa 3 — identidad exacta del puerto de catálogo (sólo marítimo). */
  puerto_origen_id?: string | null;
  puerto_destino_id?: string | null;

  msds_archivo?: string | null;
  num_contenedores?: number | null;
  tipo_embarque?: string | null;
  // Pack B+ (v13.33.0)
  tarifa_id?: string | null;
  carta_garantia?: boolean | null;
  dias_libres_destino?: number | null;
  dias_almacenaje?: number | null;
  seguro?: boolean | null;
  valor_seguro_usd?: number | null;
  notas?: string | null;
  agente_id?: string | null;
  agente_nombre?: string | null;
  naviera_id?: string | null;
  naviera_nombre?: string | null;
  /** LCL: consolidador (proveedor) elegido en la captura manual. */
  lcl_consolidador_id?: string | null;
  tipo_cambio_usd?: number | null;
  tipo_cambio_eur?: number | null;
}

export type DesvincularModo = "limpiar" | "conservar" | "solo-conceptos";

/**
 * Snapshot opcional del valor que el mapper sembró en cada campo al vincular.
 * Si el valor actual del formulario coincide con el snapshot, el campo se
 * considera "no tocado" y puede limpiarse; si difiere, el usuario lo editó
 * y se preserva.
 */
export type VincularSnapshot = Partial<Record<keyof EmbarqueFormValues, unknown>>;

export type FieldUpdate = {
  [K in keyof EmbarqueFormValues]-?: [K, EmbarqueFormValues[K]];
}[keyof EmbarqueFormValues];

const norm = (s: string) => s.trim().toLowerCase();
const esModoMaritimo = (m: string) => ["maritimo", "marítimo"].includes(norm(m));
const esModoAereo = (m: string) => ["aereo", "aéreo"].includes(norm(m));
const esFCL = (cot: CotizacionParaVincular) =>
  norm(cot.tipo_embarque ?? cot.tipo_carga ?? "") === "fcl";
const esLCL = (cot: CotizacionParaVincular) =>
  norm(cot.tipo_embarque ?? cot.tipo_carga ?? "") === "lcl";

/**
 * Construye los contenedores hijos pre-rellenados desde la cotización.
 * - FCL marítimo: N placeholders con `tipo_contenedor` del catálogo.
 * - LCL marítimo: 1 contenedor con totales (peso/volumen/piezas) de la cotización
 *   y `tipo_contenedor = "LCL"`. Crítico: sin esto, el trigger
 *   `sync_embarque_desde_contenedor` machaca los totales del embarque parent a 0.
 * - Otros: array vacío.
 */
function buildContenedoresPlaceholder(cot: CotizacionParaVincular): ContenedorBorrador[] {
  if (!esModoMaritimo(cot.modo)) return [];

  if (esLCL(cot)) {
    return [{
      ...crearContenedorVacio(1),
      tipo_contenedor: "LCL",
      peso_kg: Number(cot.peso_kg) || 0,
      volumen_m3: Number(cot.volumen_m3) || 0,
      piezas: Number(cot.piezas) || 0,
    }];
  }

  if (!esFCL(cot)) return [];
  const n = Math.max(0, Math.floor(Number(cot.num_contenedores ?? 0)));
  if (n === 0) return [];
  const tipo = cot.tipo_contenedor ?? "";
  return Array.from({ length: n }, (_, i) => ({
    ...crearContenedorVacio(i + 1),
    tipo_contenedor: tipo,
  }));
}


// ── Sub-builders ─────────────────────────────────────────────────────────────

export function buildMercanciaUpdates(cot: CotizacionParaVincular): FieldUpdate[] {
  return [
    ["clienteId", cot.cliente_id || ""],
    ["modo", cot.modo],
    ["tipo", cot.tipo],
    ["incoterm", cot.incoterm],
    ["descripcionMercancia", cot.descripcion_mercancia],
    ["tipoCarga", cot.tipo_carga || "Carga General"],
    ["tipoContenedor", cot.tipo_contenedor || ""],
    ["pesoKg", String((esModoAereo(cot.modo) ? cot.peso_fisico_kg : cot.peso_kg) || "")],
    ["volumenM3", String((esModoAereo(cot.modo) ? (resumenDimensionesAereas(cot.dimensiones_aereas ?? []).volumenM3 || Number(cot.volumen_m3) || 0) : cot.volumen_m3) || "")],
    ["piezas", String(cot.piezas || "")],
  ];
}

export function buildRutaUpdates(cot: CotizacionParaVincular): FieldUpdate[] {
  if (esModoMaritimo(cot.modo)) {
    return [
      ["puertoOrigen", cot.origen || ""],
      ["puertoDestino", cot.destino || ""],
      // Etapa 3: el embarque hereda la identidad exacta, no sólo el texto.
      ["puertoOrigenId", cot.puerto_origen_id ?? null],
      ["puertoDestinoId", cot.puerto_destino_id ?? null],
    ];
  }

  if (esModoAereo(cot.modo)) {
    return [["aeropuertoOrigen", cot.origen || ""], ["aeropuertoDestino", cot.destino || ""]];
  }
  return [["ciudadOrigen", cot.origen || ""], ["ciudadDestino", cot.destino || ""]];
}

export function buildOpcionalUpdates(cot: CotizacionParaVincular): FieldUpdate[] {
  const updates: FieldUpdate[] = [];
  if (cot.tipo_cambio_usd != null && cot.tipo_cambio_usd > 0) updates.push(["tipoCambioUSD", String(cot.tipo_cambio_usd)]);
  if (cot.tipo_cambio_eur != null && cot.tipo_cambio_eur > 0) updates.push(["tipoCambioEUR", String(cot.tipo_cambio_eur)]);
  if (cot.msds_archivo) updates.push(["msdsArchivo", cot.msds_archivo]);
  // R215-COT-02: el servicio marítimo (FCL/LCL) ya viene decidido en la
  // cotización (`tipo_embarque`). Sin sembrarlo, el paso 2 quedaba en el
  // placeholder "FCL / LCL" y bloqueaba la validación.
  if (esModoMaritimo(cot.modo)) {
    if (esFCL(cot)) updates.push(["tipoServicio", "FCL"]);
    else if (esLCL(cot)) updates.push(["tipoServicio", "LCL"]);
  }
  const contenedores = buildContenedoresPlaceholder(cot);
  if (contenedores.length > 0) updates.push(["contenedores", contenedores]);
  return updates;
}

export function buildPackBUpdates(cot: CotizacionParaVincular): FieldUpdate[] {
  return [
    ["tarifaId", cot.tarifa_id ?? ""],
    ["cartaGarantia", Boolean(cot.carta_garantia)],
    ["diasLibresDestino", String(cot.dias_libres_destino ?? 0)],
    ["diasAlmacenaje", String(cot.dias_almacenaje ?? 0)],
    ["seguro", Boolean(cot.seguro)],
    ["valorSeguroUsd", cot.valor_seguro_usd != null ? String(cot.valor_seguro_usd) : ""],
    ["notas", cot.notas ?? ""],
    // v13.303.35 — Agente y naviera se heredan de la tarifa vía cotización.
    ["agenteId", cot.agente_id ?? null],
    ["agente", cot.agente_nombre ?? ""],
    ["navieraId", cot.naviera_id ?? null],
    ["naviera", cot.naviera_nombre ?? ""],
  ];
}

// ── Public API ────────────────────────────────────────────────────────────────

/** Devuelve los pares [campo, valor] para aplicar a un formulario al vincular cotización. */
export function buildVincularCotizacionUpdates(
  cot: CotizacionParaVincular,
): Array<FieldUpdate> {
  return [
    ...buildMercanciaUpdates(cot),
    ...buildRutaUpdates(cot),
    ...buildOpcionalUpdates(cot),
    ...buildPackBUpdates(cot),
  ];
}

/**
 * Snapshot canonicalizado a partir de las actualizaciones aplicadas al vincular.
 * Permite que el caller no tenga que rastrear manualmente qué valores sembró.
 */
export function snapshotFromVincularUpdates(
  updates: Array<FieldUpdate>,
): VincularSnapshot {
  const snap: VincularSnapshot = {};
  for (const [field, value] of updates) snap[field] = value;
  return snap;
}

export { buildDesvincularCotizacionUpdates } from "./embarqueCotizacionDesvincular";
