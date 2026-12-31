import { centavos, elegible, libre, resto, type Apunte, type Linea } from "./evidencia";
import { repCancelado, type PagoLibro } from "./libroPagos";

interface Candidato {
  apunte: Apunte;
  cobros: PagoLibro[];
  clienteId: string;
}
export interface GrupoCobros {
  clave: string;
  cliente: string;
  folios: string[];
  mencionados: number;
  referencia: boolean;
  montos: Record<string, string>;
}
const MAX_OPCIONES = 5;
const MAX_COMBINACIONES = 16_384;
const MAX_POR_CLIENTE = 12;

function indexar(pagos: PagoLibro[]) {
  const porMovimiento = new Map<string, PagoLibro[]>();
  const ids = new Set<string>(), repetidos = new Set<string>();
  const lotes = new Map<string, string | null>();
  for (const p of pagos) {
    if (ids.has(p.id)) repetidos.add(p.id);
    ids.add(p.id);
    if (p.lote_id) {
      const previo = lotes.get(p.lote_id);
      lotes.set(p.lote_id, previo === undefined || previo === p.movimiento_id ? p.movimiento_id : null);
    }
    if (!p.movimiento_id) continue;
    const cobros = porMovimiento.get(p.movimiento_id) ?? [];
    cobros.push(p);
    porMovimiento.set(p.movimiento_id, cobros);
  }
  return { porMovimiento, repetidos, lotes };
}

function cobroValido(p: PagoLibro, m: Apunte, moneda: string, cuenta: string) {
  return p.tipo === "cobro" && !p.es_ajuste && !p.es_anticipo_aplicado && !repCancelado(p)
    && p.monto > 0 && p.fecha === m.fecha && p.moneda === moneda && (p.cuenta_bancaria_id === cuenta || (!p.cuenta_bancaria_id && p.lote_id))
    && p.documento_id && p.documento_folio?.trim() && p.contraparte?.trim();
}

function candidato(m: Apunte, indice: ReturnType<typeof indexar>, moneda: string, cuenta: string) {
  const cobros = indice.porMovimiento.get(m.id);
  const clienteId = cobros?.[0].contraparte_id, lote = cobros?.[0].lote_id;
  if (!cobros || !clienteId) return;
  if (lote ? indice.lotes.get(lote) !== m.id || cobros.length < 2 : cobros.length !== 1) return;
  if (cobros.some(p => indice.repetidos.has(p.id) || p.contraparte_id !== clienteId
    || p.lote_id !== lote || !cobroValido(p, m, moneda, cuenta))) return;
  // El lote es una sola partida. No reconstruir el abono desde un desglose incompleto.
  if (cobros.reduce((a, p) => a + centavos(p.monto), 0) !== centavos(m.importe)) return;
  return { apunte: m, clienteId, cobros };
}

export function porCliente(opciones: Apunte[], pagos: PagoLibro[], moneda: string, cuenta: string) {
  const indice = indexar(pagos), clientes = new Map<string, Candidato[]>();
  const frecuencia = new Map<string, number>();
  for (const m of opciones) frecuencia.set(m.id, (frecuencia.get(m.id) ?? 0) + 1);
  for (const m of opciones) {
    if (!m.version || !m.versionSaldo || frecuencia.get(m.id) !== 1) continue;
    const c = candidato(m, indice, moneda, cuenta);
    if (!c) continue;
    const grupo = clientes.get(c.clienteId) ?? [];
    grupo.push(c);
    clientes.set(c.clienteId, grupo);
  }
  return clientes;
}

function identificar(grupo: Candidato[], l: Linea): GrupoCobros {
  const cobros = grupo.flatMap(c => c.cobros);
  const folios = cobros.map(p => String(p.documento_folio));
  const ref = l.referencia.trim().toUpperCase();
  const tokens = new Set((ref + " " + l.concepto.toUpperCase()).split(/[^A-Z0-9]+/).map(t => t.replace(/^0+/, "")));
  tokens.delete("");
  const mencionados = folios.filter(f => tokens.has(f.toUpperCase()) || tokens.has(f.toUpperCase().replace(/^F?0*/, ""))).length;
  const referencia = !!ref && grupo.every(c => c.apunte.referencia.trim().toUpperCase() === ref);
  const montos = Object.fromEntries(grupo.map(c => [c.apunte.id, String(libre(c.apunte) / 100)]));
  const clave = JSON.stringify([l.id, l.versionLinea, l.referencia, grupo.map(c =>
    [c.apunte.id, c.apunte.version, c.apunte.versionSaldo, c.apunte.referencia, libre(c.apunte), c.clienteId,
      c.cobros.map(p => [p.id, p.lote_id, p.documento_id, p.documento_folio, p.monto]).sort()])]);
  return { cliente: String(cobros[0].contraparte), folios, mencionados, referencia, montos, clave };
}

// Subconjuntos sin recursión y con límites globales. Un empate nunca decide por el usuario.
export function sugerirCobros(l: Linea, opciones: Apunte[], pagos: PagoLibro[], moneda: string, cuenta: string) {
  const grupos: GrupoCobros[] = [];
  if (!l.versionLinea || !pagos.length) return { grupos, incompleta: false };
  const pendiente = resto(l);
  const elegibles = opciones.filter(m => elegible(m) && l.importe > 0 && m.importe > 0 && m.fecha === l.fecha
    && m.aplicado >= 0 && libre(m) > 0 && libre(m) <= pendiente);
  let incompleta = false, intentos = 0;
  for (const candidatos of porCliente(elegibles, pagos, moneda, cuenta).values()) {
    if (candidatos.length > MAX_POR_CLIENTE) incompleta = true;
    const lista = candidatos.slice(0, MAX_POR_CLIENTE);
    for (let mask = 1; mask < 2 ** lista.length; mask++) {
      if (++intentos > MAX_COMBINACIONES || grupos.length === MAX_OPCIONES) return { grupos, incompleta: true };
      const grupo = lista.filter((_, i) => mask & (1 << i));
      if (grupo.length === 1 && grupo[0].cobros.length === 1) continue;
      if (grupo.reduce((s, c) => s + libre(c.apunte), 0) !== pendiente) continue;
      grupos.push(identificar(grupo, l));
    }
  }
  return { grupos, incompleta };
}
