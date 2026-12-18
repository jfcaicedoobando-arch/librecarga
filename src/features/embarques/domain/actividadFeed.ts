/**
 * Dominio del feed unificado de actividad de un embarque.
 * Sin dependencias de React: normaliza, deduplica y agrupa por día.
 */
import { fechaDiaNegocio } from '@/lib/formatters';
import { claveActividadHecho } from './actividadCorrelacion';

export type ActividadCategoria = 'operacion' | 'comercial' | 'finanzas' | 'riesgo' | 'cierre';

export interface ActividadRow {
  id: string;
  categoria: string;
  tipo: string;
  fecha: string;
  usuario: string | null;
  accion: string | null;
  titulo: string | null;
  descripcion: string | null;
  monto: number | null;
  moneda: string | null;
  ref_tipo: string | null;
  ref_id: string | null;
  dedupe_key: string | null;
  detalles: unknown;
}

export interface ActividadItem {
  id: string;
  categoria: ActividadCategoria;
  tipo: string;
  fecha: string;
  usuario: string;
  accion: string;
  titulo: string;
  descripcion?: string;
  monto?: number;
  moneda?: string;
  refTipo?: string;
  refId?: string;
  /** Clave del hecho de negocio: mismo hecho registrado por varias fuentes. */
  dedupeKey?: string;
  detalles?: Record<string, unknown>;
  /** P2-3: registros técnicos del mismo hecho de negocio (expandibles). */
  relacionados?: ActividadItem[];


}

export interface ActividadGrupo {
  dia: string;
  items: ActividadItem[];
}

const CATEGORIAS: ActividadCategoria[] = ['operacion', 'comercial', 'finanzas', 'riesgo', 'cierre'];

export const CATEGORIA_LABEL: Record<ActividadCategoria, string> = {
  operacion: 'Operación',
  comercial: 'Comercial',
  finanzas: 'Finanzas',
  riesgo: 'Riesgo',
  cierre: 'Cierre',
};

function normalizarCategoria(valor: string): ActividadCategoria {
  return (CATEGORIAS as string[]).includes(valor) ? (valor as ActividadCategoria) : 'operacion';
}

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function textoOpcional(valor: string | null): string | undefined {
  return valor?.trim() || undefined;
}

function normalizarFila(r: ActividadRow): ActividadItem {
  return {
    id: r.id,
    categoria: normalizarCategoria(r.categoria),
    tipo: r.tipo,
    fecha: r.fecha,
    usuario: r.usuario?.trim() ?? '',
    accion: textoOpcional(r.accion) ?? r.tipo,
    titulo: textoOpcional(r.titulo) ?? (r.accion ?? r.tipo),
    descripcion: textoOpcional(r.descripcion),
    monto: typeof r.monto === 'number' ? r.monto : undefined,
    moneda: r.moneda ?? undefined,
    refTipo: r.ref_tipo ?? undefined,
    refId: r.ref_id ?? undefined,
    dedupeKey: textoOpcional(r.dedupe_key),
    detalles: esObjeto(r.detalles) ? r.detalles : undefined,
  };
}

export function normalizarActividad(rows: ActividadRow[]): ActividadItem[] {
  return rows.filter((r) => !!r.fecha).map(normalizarFila);
}


/** Un `accion` técnico viene del backend en snake_case (p.ej. `cambiar_estado`). */
function esAccionTecnica(accion: string): boolean {
  return /^[a-z0-9]+(_[a-z0-9]+)+$/.test(accion);
}

/** Qué tan útil es la fila para una persona: gana el evento humano más detallado. */
function utilidad(item: ActividadItem): number {
  return (
    (esAccionTecnica(item.accion) ? 0 : 1000) +
    (item.descripcion ? 100 + Math.min(item.descripcion.length, 100) : 0) +
    Math.min(item.titulo.length, 100) +
    (item.detalles ? 50 : 0)
  );
}

/**
 * Elimina duplicados de un mismo hecho registrado en varias fuentes
 * (por ejemplo un cambio de estado guardado en nota, evento y bitácora).
 * Las notas/eventos con ID de origen conservan sus fuentes para el agrupador.
 * Las claves y cambios de estado legacy mantienen su tratamiento anterior.
 * Sin correlación, texto y minuto NO prueban duplicidad: sólo el mismo ID.
 */
export function deduplicarActividad(items: ActividadItem[]): ActividadItem[] {
  const ganadorPorKey = new Map<string, ActividadItem>();
  for (const item of items) {
    if (!item.dedupeKey) continue;
    const actual = ganadorPorKey.get(item.dedupeKey);
    if (!actual || utilidad(item) > utilidad(actual)) {
      ganadorPorKey.set(item.dedupeKey, item);
    }
  }

  const conClave = items.filter((i) => i.id.startsWith('bit-'));
  const clavesBitacora = new Set(
    conClave.map((i) => `${i.fecha.slice(0, 16)}`),
  );
  const vistos = new Set<string>();
  const out: ActividadItem[] = [];
  for (const item of items) {
    // Nota/evento y sus bitácoras exactas deben llegar completos al agrupador.
    // Sólo se descarta una repetición del MISMO registro, nunca otro ID.
    if (claveActividadHecho(item)) {
      const registro = `registro|${item.id}`;
      if (!vistos.has(registro)) out.push(item);
      vistos.add(registro);
      continue;
    }
    if (item.dedupeKey) {
      if (ganadorPorKey.get(item.dedupeKey)?.id !== item.id) continue;
      out.push(item);
      continue;
    }
    const esCambioEstadoAjeno =
      !item.id.startsWith('bit-') &&
      (item.accion === 'Cambio de estado' || item.titulo.startsWith('Estado cambiado a')) &&
      clavesBitacora.has(item.fecha.slice(0, 16));
    if (esCambioEstadoAjeno) continue;
    const clave = `registro|${item.id}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    out.push(item);
  }
  return out;
}


export function ordenarActividad(items: ActividadItem[]): ActividadItem[] {
  return [...items].sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0));
}

export function filtrarPorCategoria(
  items: ActividadItem[],
  categoria: ActividadCategoria | 'todos',
): ActividadItem[] {
  if (categoria === 'todos') return items;
  return items.filter((i) => i.categoria === categoria);
}

export function agruparPorDia(items: ActividadItem[]): ActividadGrupo[] {
  const grupos = new Map<string, ActividadItem[]>();
  for (const item of items) {
    const dia = fechaDiaNegocio(item.fecha) ?? 'Sin fecha válida';
    const lista = grupos.get(dia);
    if (lista) lista.push(item);
    else grupos.set(dia, [item]);
  }
  return Array.from(grupos.entries()).map(([dia, lista]) => ({ dia, items: lista }));
}

export function contarPorCategoria(items: ActividadItem[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of items) out[item.categoria] = (out[item.categoria] ?? 0) + 1;
  return out;
}
