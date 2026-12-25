/**
 * Detecta, antes de cargar en borrador, tarifas que ya existen (vigentes,
 * programadas o en borrador con vigencia que se cruza) o que vienen repetidas
 * en el mismo lote. Lógica pura: la pantalla decide cuáles conservar.
 */
import { indiceRutas } from "./indiceRutas";
import type { TarifaImport } from "./importarTarifas";
import { resolverIdCanonicoTipo, type TipoContenedorCanonico } from "@/features/catalogos/domain";

export interface TarifaExistente {
  id: string; agente_id: string; naviera_id: string | null; ruta_id: string | null; tipo_contenedor_id: string | null;
  flete_base: number; vigente_desde: string; vigente_hasta: string;
  estado?: string | null; estado_aprobacion?: string | null;
}
type Ruta = { id: string; puerto_origen_id: string; puerto_destino_id: string };

export interface Conflicto {
  /** Índice dentro del lote. */
  indice: number;
  tipo: "existente" | "repetida";
  /** Flete de la tarifa existente o del primer renglón repetido. */
  fleteOtro: number;
  vigenciaOtro: string;
  estadoOtro: string;
}

function agrupar<T>(indice: Map<string, T[]>, clave: string, item: T) {
  const grupo = indice.get(clave);
  if (grupo) grupo.push(item);
  else indice.set(clave, [item]);
}

const clave = (agente: string, naviera: string, ruta: string, tipo: string) => `${agente}|${naviera}|${ruta}|${tipo}`;
const seCruzan = (a1: string, a2: string, b1: string, b2: string) => a1 <= b2 && b1 <= a2;

/** Una tarifa existente cuenta si no fue reemplazada/rechazada y no ha vencido. */
function estaActiva(e: TarifaExistente, hoy: string): boolean {
  return e.estado !== "reemplazada" && e.estado_aprobacion !== "rechazada" && e.vigente_hasta >= hoy;
}

export function detectarConflictos(
  lote: readonly TarifaImport[], existentes: readonly TarifaExistente[], rutas: readonly Ruta[], hoy: string,
  tipos: readonly TipoContenedorCanonico[] = [],
): Conflicto[] {
  const porClave = new Map<string, TarifaExistente[]>();
  for (const e of existentes) {
    if (!estaActiva(e, hoy)) continue;
    if (!e.naviera_id || !e.ruta_id || !e.tipo_contenedor_id) continue;
    const k = clave(e.agente_id, e.naviera_id, e.ruta_id, resolverIdCanonicoTipo(tipos, e.tipo_contenedor_id));
    agrupar(porClave, k, e);
  }
  const buscarRuta = lote.some(t => !t.input.ruta_id) ? indiceRutas(rutas) : undefined;
  const vistos = new Map<string, TarifaImport[]>();
  const out: Conflicto[] = [];
  lote.forEach((t, indice) => {
    const i = t.input;
    const ruta = i.ruta_id || (buscarRuta?.(t.origenId, t.destinoId) ?? `nueva:${t.origenId}>${t.destinoId}`);
    const k = clave(i.agente_id, i.naviera_id, ruta, resolverIdCanonicoTipo(tipos, i.tipo_contenedor_id));
    const previa = (vistos.get(k) ?? []).find((p) => seCruzan(p.input.vigente_desde, p.input.vigente_hasta, i.vigente_desde, i.vigente_hasta));
    const existente = (porClave.get(k) ?? []).find((e) => seCruzan(e.vigente_desde, e.vigente_hasta, i.vigente_desde, i.vigente_hasta));
    if (existente) {
      out.push({ indice, tipo: "existente", fleteOtro: Number(existente.flete_base), vigenciaOtro: `${existente.vigente_desde} → ${existente.vigente_hasta}`, estadoOtro: existente.estado_aprobacion === "borrador" ? "borrador" : "vigente" });
    } else if (previa) {
      out.push({ indice, tipo: "repetida", fleteOtro: previa.input.flete_base, vigenciaOtro: `${previa.input.vigente_desde} → ${previa.input.vigente_hasta}`, estadoOtro: `fila ${previa.fila}` });
    }
    agrupar(vistos, k, t);
  });
  return out;
}

/** Por defecto se conservan sólo las tarifas sin conflicto. */
export function seleccionInicial(total: number, conflictos: readonly Conflicto[]): Set<number> {
  const omitir = new Set(conflictos.map((c) => c.indice));
  return new Set(Array.from({ length: total }, (_, i) => i).filter((i) => !omitir.has(i)));
}
