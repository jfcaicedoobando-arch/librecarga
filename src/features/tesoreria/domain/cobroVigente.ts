import type { EstadoCuentaBancario, MovimientoEstadoCuenta } from "./estadoCuenta";
import type { PagoLibro } from "./libroPagos";
import type { PagoDetalle } from "./pagoDetalle";

export interface CobroVigente {
  pago: string;
  factura: string;
  folio: string;
  cliente: string;
  anterior?: string;
}

// Identificador de bitácora, nunca una fuente para atribuir el pago a una factura.
const marca = /\s*\[Reasignado desde pago ([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})\]\s*$/i;

export function notaCobro(notas: string | null) {
  const anterior = notas?.match(marca)?.[1];
  const texto = anterior ? notas?.replace(/(?:\s*\[Reasignado desde pago [\da-f-]{36}\])+\s*$/i, "").trim() : notas;
  return { anterior, texto };
}

function esAbonoIndividual({ tipo, pago, movimiento }: PagoDetalle) {
  return tipo === "cobro" && pago.tipo === tipo && !pago.lote_id && !pago.es_ajuste && pago.estado_rep !== "Cancelado"
    && pago.cuenta_bancaria_id && pago.cuenta_bancaria_id === movimiento?.cuenta_bancaria_id
    && movimiento.fecha === pago.fecha && movimiento.cargo === 0 && movimiento.abono > 0 && movimiento.abono === pago.monto;
}

export function cobroDeDetalle(detalle: PagoDetalle): CobroVigente | undefined {
  const { pago, aplicaciones } = detalle;
  const [a] = aplicaciones;
  if (!esAbonoIndividual(detalle) || aplicaciones.length !== 1 || a.documento_tipo !== "cliente" || a.pago_id !== pago.id
    || !a.documento_id || !a.folio?.trim() || !pago.contraparte?.trim()) return;
  return { pago: pago.id, factura: a.documento_id, folio: a.folio, cliente: pago.contraparte,
    anterior: notaCobro(pago.notas).anterior };
}

function coincide(m: MovimientoEstadoCuenta, p: PagoLibro, estado: EstadoCuentaBancario) {
  return p.movimiento_id === m.id && p.cuenta_bancaria_id === estado.cuenta_id && p.moneda === estado.moneda
    && m.fecha === p.fecha && m.abono > 0 && m.abono === p.monto && !m.cargo
    && !m.pago_proveedor_id && !m.anticipo_proveedor_id && !m.pago_proveedor_lote_id
    && !p.lote_id && !p.es_ajuste && !p.es_anticipo_aplicado && p.estado_rep !== "Cancelado";
}

/** El vínculo debe ser unívoco en ambos sentidos. El concepto bancario se conserva intacto. */
export function identificarCobros(estado: EstadoCuentaBancario, pagos: PagoLibro[]): EstadoCuentaBancario {
  const porId = new Map<string, PagoLibro | null>();
  const vistos = new Set<string>();
  const ambiguos = new Set<string>();
  for (const p of pagos) {
    if (p.tipo !== "cobro") continue;
    porId.set(p.id, porId.has(p.id) ? null : p);
    if (!p.movimiento_id) continue;
    if (vistos.has(p.movimiento_id)) ambiguos.add(p.movimiento_id);
    vistos.add(p.movimiento_id);
  }
  const movimientos = estado.movimientos.map(m => {
    const p = m.pago_factura_id && porId.get(m.pago_factura_id);
    if (!p || ambiguos.has(m.id) || !p.documento_id || !p.documento_folio?.trim() || !p.contraparte?.trim()
      || !coincide(m, p, estado)) return m;
    return { ...m, cobroVigente: { pago: p.id, factura: p.documento_id, folio: p.documento_folio,
      cliente: p.contraparte, anterior: notaCobro(p.notas).anterior } };
  });
  return { ...estado, movimientos };
}
