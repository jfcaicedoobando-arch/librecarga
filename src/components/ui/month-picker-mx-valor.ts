/**
 * Estado de captura por teclado de `MonthPickerMx`: texto visible `MM/AAAA`
 * ↔ valor `YYYY-MM`.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { caretTrasMascara, parseFlexible } from "./date-picker-mx-helpers";

export const MENSAJE_PERIODO_INVALIDO = "Periodo inválido. Usa MM/AAAA.";
export const MESES_ES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];
export const MESES_ES_SHORT = [
  "Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic",
];

/** `YYYY-MM` → `MM/AAAA` (o "" si no es un periodo válido). */
export function ymADisplay(ym: string): string {
  if (!/^\d{4}-\d{2}/.test(ym)) return "";
  return `${ym.slice(5, 7)}/${ym.slice(0, 4)}`;
}

const esPeriodoValido = (anio: number, mes: number) => mes >= 1 && mes <= 12 && anio >= 1900 && anio <= 2100;

/** Máscara `MM/AAAA` tolerante a separadores tecleados. */
export function aplicarMascaraPeriodo(raw: string): string {
  const limpio = raw.replace(/[^\d/.-]/g, "");
  if (!/[/.-]/.test(limpio)) {
    const d = limpio.replace(/\D/g, "").slice(0, 6);
    return d.length <= 2 ? d : `${d.slice(0, 2)}/${d.slice(2, 6)}`;
  }
  const trailing = /[/.-]$/.test(limpio);
  const partes = limpio.split(/[/.-]+/).filter((p, i) => i < 2 && (p !== "" || i === 0));
  const mm = partes[0].slice(0, 2);
  const yyyy = (partes[1] ?? "").slice(0, 4);
  const mmNorm = trailing || yyyy ? mm.padStart(2, "0") : mm;
  return !yyyy && !trailing ? mmNorm : `${mmNorm}/${yyyy}`;
}

/** `MM/AAAA` → `YYYY-MM`, o `null` si es inválido. */
export function parsearPeriodo(texto: string): string | null {
  const m = texto.trim().match(/^(\d{1,2})[/.-](\d{4})$/);
  if (!m) return null;
  const [mes, anio] = [Number(m[1]), Number(m[2])];
  return esPeriodoValido(anio, mes) ? `${anio}-${String(mes).padStart(2, "0")}` : null;
}

function parsearIsoPeriodo(texto: string): string | null {
  const m = texto.trim().match(/^(\d{4})[/.-](\d{1,2})$/);
  if (!m) return null;
  const [anio, mes] = [Number(m[1]), Number(m[2])];
  return esPeriodoValido(anio, mes) ? `${anio}-${String(mes).padStart(2, "0")}` : null;
}

function validarRangoPeriodo(ym: string, min?: string, max?: string): string | null {
  const [minYm, maxYm] = [min?.slice(0, 7), max?.slice(0, 7)];
  const fueraMin = Boolean(minYm && ym < minYm);
  const fueraMax = Boolean(maxYm && ym > maxYm);
  if (!fueraMin && !fueraMax) return null;
  if (minYm && maxYm) return `El periodo debe estar entre ${ymADisplay(minYm)} y ${ymADisplay(maxYm)}.`;
  if (fueraMin && minYm) return `El periodo debe ser igual o posterior a ${ymADisplay(minYm)}.`;
  return maxYm ? `El periodo debe ser igual o anterior a ${ymADisplay(maxYm)}.` : null;
}

export interface MonthPickerValorOptions {
  min?: string;
  max?: string;
  clearable?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  onInvalidChange?: (invalid: boolean) => void;
}

export function useMonthPickerMxValor(
  value: string,
  onChange: (v: string) => void,
  options: MonthPickerValorOptions = {},
) {
  const { min, max, clearable = true, disabled = false, readOnly = false, onInvalidChange } = options;
  const bloqueado = disabled || readOnly;
  const [text, setText] = useState(() => ymADisplay(value));
  const [internalError, setInternalError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const purgingRef = useRef(false);
  const onInvalidChangeRef = useRef(onInvalidChange);
  const invalid = Boolean(internalError);

  if (bloqueado && (internalError || text !== ymADisplay(value))) {
    setText(ymADisplay(value));
    setInternalError(null);
  }

  useEffect(() => { onInvalidChangeRef.current = onInvalidChange; }, [onInvalidChange]);
  useEffect(() => { onInvalidChangeRef.current?.(invalid); }, [invalid]);

  useEffect(() => {
    if (purgingRef.current) {
      purgingRef.current = false;
      if (!value) return;
    }
    if (document.activeElement !== inputRef.current) {
      setText(ymADisplay(value));
      setInternalError(null);
    }
  }, [value]);

  useEffect(() => {
    if (bloqueado || !value) return;
    const rangoError = validarRangoPeriodo(value, min, max);
    if (rangoError) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- mantiene el mensaje de rango al purgar un valor existente (B-038)
      setInternalError(rangoError);
      if (clearable) { purgingRef.current = true; onChange(""); }
    } else {
      setInternalError((prev) => (prev && prev !== MENSAJE_PERIODO_INVALIDO ? null : prev));
    }
  }, [value, min, max, bloqueado, clearable, onChange]);

  const purgarSiAplica = useCallback(() => {
    if (value && clearable) { purgingRef.current = true; onChange(""); }
  }, [clearable, onChange, value]);

  const emitir = useCallback((ym: string) => {
    const rangoError = validarRangoPeriodo(ym, min, max);
    if (rangoError) {
      setText(ymADisplay(ym));
      setInternalError(rangoError);
      purgarSiAplica();
      return;
    }
    purgingRef.current = false;
    setText(ymADisplay(ym));
    setInternalError(null);
    if (ym !== value) onChange(ym);
  }, [max, min, onChange, purgarSiAplica, value]);

  const commit = useCallback((raw: string) => {
    if (bloqueado) return;
    const trimmed = raw.trim();
    if (!trimmed) {
      purgingRef.current = false;
      setInternalError(null);
      if (!clearable) setText(ymADisplay(value));
      else if (value) onChange("");
      return;
    }
    const ym = parsearPeriodo(trimmed);
    if (ym) { emitir(ym); return; }
    setInternalError(MENSAJE_PERIODO_INVALIDO);
    purgarSiAplica();
  }, [bloqueado, clearable, emitir, onChange, purgarSiAplica, value]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (bloqueado) return;
    const raw = e.target.value;
    const pos = e.target.selectionStart ?? raw.length;
    const alFinal = pos >= raw.length;
    const masked = aplicarMascaraPeriodo(raw);
    setText(masked);
    const caret = alFinal ? masked.length : caretTrasMascara(masked, raw.slice(0, pos).replace(/\D/g, "").length);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el && document.activeElement === el) el.setSelectionRange(caret, caret);
    });
    purgingRef.current = false;
    if (internalError) setInternalError(null);
    if (masked.length === 7) {
      const ym = parsearPeriodo(masked);
      if (ym) emitir(ym);
    } else if (masked.length === 0 && value && clearable) {
      onChange("");
    }
  };

  /** Pegado tolerante (v13.823.290): `MM/AAAA`, `YYYY-MM`, fecha completa. */
  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    if (bloqueado) return;
    e.preventDefault();
    const pegado = e.clipboardData.getData("text").trim();
    if (!pegado) return;
    const ym = parsearPeriodo(pegado) ?? parsearIsoPeriodo(pegado) ?? parseFlexible(pegado)?.slice(0, 7) ?? null;
    if (ym) { emitir(ym); return; }
    setInternalError(MENSAJE_PERIODO_INVALIDO);
    purgarSiAplica();
  };

  const limpiar = () => {
    if (!clearable || bloqueado) return;
    purgingRef.current = false;
    setText("");
    setInternalError(null);
    onChange("");
  };

  return { text, invalid, internalError, inputRef, commit, handleChange, handlePaste, emitir, limpiar };
}
