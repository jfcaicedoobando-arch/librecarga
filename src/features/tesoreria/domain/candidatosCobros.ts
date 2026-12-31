import { centavos, type Apunte } from "./evidencia";
import { repCancelado, type PagoLibro } from "./libroPagos";

export interface Candidato {
  apunte: Apunte;
  cobros: PagoLibro[];
  clienteId: string;
}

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
