import { formatFechaHora } from "@/lib/formatters";
import { centavos, libre, type Apunte, type Linea } from "./evidencia";

export function coincidenciasAbono(linea: Linea, movimientos: Apunte[]) {
  if (linea.importe <= 0) return [];
  const ref = linea.referencia.trim().toUpperCase();
  return movimientos.filter(m => m.importe > 0 && centavos(m.importe) === centavos(linea.importe)
    && (m.fecha === linea.fecha || (ref.length >= 6 && ref === m.referencia.trim().toUpperCase())));
}

export function tieneRelaciones(m: Apunte) {
  return !!m.aplicado || !!m.cobros || (!!m.tipoRegistro && m.tipoRegistro !== "otro");
}

const captura: Intl.DateTimeFormatOptions = {
  timeZone: "America/Mexico_City", day: "2-digit", month: "short", year: "numeric",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
};

export function identificadores(opciones: Apunte[]) {
  const saldos = new Map<number, number>();
  const prefijos = new Map<string, number>();
  for (const m of opciones) {
    saldos.set(libre(m), (saldos.get(libre(m)) ?? 0) + 1);
    const corto = m.id.slice(0, 8);
    prefijos.set(corto, (prefijos.get(corto) ?? 0) + 1);
  }
  const ids = new Map<string, string>();
  for (const m of opciones) {
    if ((saldos.get(libre(m)) ?? 0) < 2 && (m.repeticiones ?? 0) < 2) continue;
    const corto = m.id.slice(0, 8);
    const fecha = Date.parse(m.capturadoEn ?? "");
    const hora = Number.isFinite(fecha) ? " · Captura " + formatFechaHora(m.capturadoEn, captura) + " (CDMX)" : "";
    ids.set(m.id, "Apunte " + (prefijos.get(corto) === 1 ? corto : m.id) + hora);
  }
  return ids;
}

export function diferente(m: Apunte, fecha: string, referencia?: string) {
  return m.fecha === fecha && !!m.referencia.trim() && !!referencia?.trim() &&
    m.referencia.trim().toUpperCase() !== referencia.trim().toUpperCase();
}

export function sinReferencia(m: Apunte) {
  return "El movimiento no tiene referencia bancaria. Verifica el " +
    (m.importe < 0 ? "beneficiario" : "ordenante") + " antes de vincular.";
}
