import { applyMaskTyping, isoToDisplay, parseDisplay } from "./date-picker-mx-helpers";

export const HORA_DEFAULT = "09:00";
export const MENSAJE_FECHA_HORA_INVALIDA = "Fecha inválida. Usa DD/MM/AAAA HH:MM.";

/** `YYYY-MM-DDTHH:mm` → `DD/MM/AAAA HH:MM`. */
export function valorADisplay(v: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(v)) return "";
  const fecha = `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}`;
  const hora = v.slice(11, 16);
  return hora ? `${fecha} ${hora}` : fecha;
}

function aplicarMascaraHora(raw: string, pad: boolean): string {
  const limpio = raw.replace(/[^\d:]/g, "");
  if (!limpio.includes(":")) {
    const d = limpio.replace(/\D/g, "").slice(0, 4);
    return d.length <= 2 ? d : `${d.slice(0, 2)}:${d.slice(2, 4)}`;
  }
  const trailing = /:$/.test(limpio);
  const [hRaw = "", mRaw = ""] = limpio.split(/:+/);
  const h = hRaw.slice(0, 2);
  const m = mRaw.slice(0, 2);
  const hNorm = pad && (trailing || m.length > 0) && h.length > 0 ? h.padStart(2, "0") : h;
  return m.length > 0 || trailing ? `${hNorm}:${m}` : hNorm;
}

/**
 * Máscara `DD/MM/AAAA HH:MM` tolerante a separadores (`/`, `-`, `.`, espacio,
 * `T`, `:`) y captura corrida de 12 dígitos (`050420260930` → `05/04/2026 09:30`).
 */
export function aplicarMascaraFechaHora(raw: string, pad = true): string {
  const sepMatch = raw.match(/[ T]/);
  if (!sepMatch || sepMatch.index === undefined) {
    const limpio = raw.replace(/[^\d/.-]/g, "");
    if (!/[/.-]/.test(limpio)) {
      const d = limpio.replace(/\D/g, "").slice(0, 12);
      const fecha = applyMaskTyping(d.slice(0, 8), pad);
      return d.length <= 8 ? fecha : `${fecha} ${aplicarMascaraHora(d.slice(8), pad)}`;
    }
    return applyMaskTyping(limpio, pad);
  }
  const fecha = applyMaskTyping(raw.slice(0, sepMatch.index), pad);
  const hora = aplicarMascaraHora(raw.slice(sepMatch.index + 1), pad);
  return !hora && !/[ T]$/.test(raw.slice(0, sepMatch.index + 1)) ? fecha : `${fecha} ${hora}`;
}

/** `DD/MM/AAAA HH:MM` → `YYYY-MM-DDTHH:mm`, o `null` si es inválido. */
export function parsearFechaHora(texto: string): string | null {
  const m = texto.trim().match(/^(\d{2}\/\d{2}\/\d{4})(?:[ T](\d{1,2})(?::(\d{2}))?)?$/);
  if (!m) return null;
  const iso = parseDisplay(m[1]);
  if (!iso) return null;
  const hh = m[2] === undefined ? 9 : Number(m[2]);
  const mi = m[3] === undefined ? 0 : Number(m[3]);
  if (hh > 23 || mi > 59) return null;
  return `${iso}T${String(hh).padStart(2, "0")}:${String(mi).padStart(2, "0")}`;
}

function fmtLimite(limite: string): string {
  return limite.length === 10 ? isoToDisplay(limite) : valorADisplay(limite.slice(0, 16));
}

export function validarRangoFechaHora(dt: string, min?: string, max?: string): string | null {
  const cmpMin = min ? (min.length === 10 ? `${min}T00:00` : min.slice(0, 16)) : undefined;
  const cmpMax = max ? (max.length === 10 ? `${max}T23:59` : max.slice(0, 16)) : undefined;
  const fueraMin = Boolean(cmpMin && dt < cmpMin);
  const fueraMax = Boolean(cmpMax && dt > cmpMax);
  if (!fueraMin && !fueraMax) return null;
  if (min && max) return `La fecha y hora deben estar entre el ${fmtLimite(min)} y el ${fmtLimite(max)}.`;
  if (fueraMin && min) return `La fecha y hora deben ser iguales o posteriores al ${fmtLimite(min)}.`;
  return max ? `La fecha y hora deben ser iguales o anteriores al ${fmtLimite(max)}.` : null;
}
