import { z } from "zod";
import { centavos, elegible, libre, type Apunte, type Linea } from "./evidencia";
import type { PagoLibro } from "./libroPagos";
import { porCliente, type Candidato } from "./candidatosCobros";
import { rangoFechasIso } from "./tolerancia";

export const MARCA_REP = "[Extracto bancario + REP] ";
const fechaIso = z.iso.date();

export function rangoRep(fecha: string) {
  return fechaIso.safeParse(fecha).success ? rangoFechasIso(fecha, 2) : null;
}

export function esSoporteRep(motivo: string): boolean {
  return motivo.startsWith(MARCA_REP);
}

function importeExacto(importe: number) {
  const valor = centavos(importe);
  return valor > 0 && Number.isSafeInteger(valor) && valor / 100 === importe;
}

function partidaCompleta(m: Apunte) {
  return m.id.trim() && elegible(m) && m.aplicado === 0
    && importeExacto(m.importe) && centavos(m.importe) === libre(m)
    && (m.disponible === undefined || m.disponible === m.importe)
    && (m.motivoElegibilidad == null || m.motivoElegibilidad === "disponible");
}

function conRep(p: PagoLibro) {
  return p.id.trim() && p.documento_id?.trim() && p.contraparte_id?.trim() && importeExacto(p.monto)
    && p.estado_rep === "Timbrado" && p.folio_rep?.trim();
}

function desgloseCompleto(m: Apunte, cobros: PagoLibro[]) {
  const tipo = cobros.length > 1 ? "lote_cobro" : "cobro";
  return (m.tipoRegistro == null || m.tipoRegistro === tipo)
    && (m.cobros === undefined || m.cobros === cobros.length) && cobros.every(conRep);
}

const porId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);

function abonoSinAplicar(linea: Linea) {
  return linea.versionLinea?.trim() && linea.id.trim() && linea.fecha.trim() && importeExacto(linea.importe)
    && !linea.revision?.historica && !linea.revision?.aclaracion && !linea.vinculos.length;
}

/** porCliente comprueba que cada pago coincida con la fecha original de su apunte. */
export function candidatoConRep(linea: Linea, { apunte, cobros }: Candidato) {
  const rango = rangoRep(linea.fecha);
  return rango && fechaIso.safeParse(apunte.fecha).success && apunte.fecha >= rango.desde && apunte.fecha <= rango.hasta
    && abonoSinAplicar(linea) && partidaCompleta(apunte) && desgloseCompleto(apunte, cobros);
}

type Reparto = [linea: Linea, ...Parameters<typeof porCliente>, partidas: { movimiento: string; importe: number }[]];

/** Comprueba la selección completa, aun si se armó a mano fuera de las sugerencias. */
export function claveSoporteRep(...[linea, apuntes, pagos, moneda, cuenta, partidas]: Reparto): string | undefined {
  if (!cuenta.trim() || !moneda.trim()) return;

  const montos = new Map(partidas.map(p => [p.movimiento, p.importe]));
  if (!montos.size || montos.size !== partidas.length) return;
  const elegidos = apuntes.filter(m => montos.has(m.id));
  if (elegidos.length !== montos.size || elegidos.some(m => montos.get(m.id) !== m.importe)) return;
  if (elegidos.reduce((suma, m) => suma + libre(m), 0) !== centavos(linea.importe)) return;

  // porCliente descarta pagos repetidos, lotes incompletos y apuntes sin versiones.
  const [grupo] = porCliente(elegidos, pagos, moneda, cuenta).values();
  if (grupo?.length !== partidas.length || grupo.some(c => !candidatoConRep(linea, c))) return;
  const cobros = grupo.flatMap(c => c.cobros).sort(porId);
  if (cobros.length < 2) return;

  return JSON.stringify({
    pagos: cobros.map(p => ({ id: p.id, rep: p.folio_rep, fecha: p.fecha })), cuenta, moneda, cliente: grupo[0].clienteId,
    linea: [linea.id, linea.statementId, linea.version, linea.versionLinea, linea.fecha, linea.importe, linea.referencia],
    movimientos: elegidos.sort(porId).map(m => [m.id, m.version, m.versionSaldo, m.importe, m.referencia]),
    desglose: cobros.map(p => [p.id, p.movimiento_id, p.lote_id, p.documento_id, p.documento_folio,
      p.cuenta_bancaria_id, p.monto, p.estado_rep]),
  });
}
