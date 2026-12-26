/**
 * Estado de captura por teclado de `MonthPickerMx`: texto visible `MM/AAAA`
 * ↔ valor `YYYY-MM`.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { parseFlexible } from "./date-picker-mx-helpers";

export const MESES_ES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];

export const MESES_ES_SHORT = [
  "Ene", "Feb", "Mar", "Abr", "May", "Jun",
  "Jul", "Ago", "Sep", "Oct", "Nov", "Dic",
];

/** `YYYY-MM` → `MM/AAAA` (o "" si no es un periodo válido). */
export function ymADisplay(ym: string): string {
  if (!/^\d{4}-\d{2}/.test(ym)) return "";
  return `${ym.slice(5, 7)}/${ym.slice(0, 4)}`;
}

function esPeriodoValido(anio: number, mes: number): boolean {
  return mes >= 1 && mes <= 12 && anio >= 1900 && anio <= 2100;
}

/** Máscara `MM/AAAA` tolerante a separadores tecleados. */
export function aplicarMascaraPeriodo(raw: string): string {
  const limpio = raw.replace(/[^\d/.-]/g, "");
  const conSep = /[/.-]/.test(limpio);
  if (!conSep) {
    const digitos = limpio.replace(/\D/g, "").slice(0, 6);
    if (digitos.length <= 2) return digitos;
    return `${digitos.slice(0, 2)}/${digitos.slice(2, 6)}`;
  }
  const trailing = /[/.-]$/.test(limpio);
  const partes = limpio.split(/[/.-]+/).filter((p, i) => i < 2 && (p !== "" || i === 0));
  const mm = partes[0].slice(0, 2);
  const yyyy = (partes[1] ?? "").slice(0, 4);
  const mmNorm = trailing || yyyy ? mm.padStart(2, "0") : mm;
  if (!yyyy && !trailing) return mmNorm;
  return `${mmNorm}/${yyyy}`;
}

/** `MM/AAAA` → `YYYY-MM`, o `null` si es inválido. */
export function parsearPeriodo(texto: string): string | null {
  const m = texto.trim().match(/^(\d{1,2})[/.-](\d{4})$/);
  if (!m) return null;
  const mes = Number(m[1]);
  const anio = Number(m[2]);
  if (!esPeriodoValido(anio, mes)) return null;
  return `${anio}-${String(mes).padStart(2, "0")}`;
}

/** `YYYY-MM` (o separador `/`/`.`) validado en rango calendario 1900–2100 y mes 1–12. */
function parsearIsoPeriodo(texto: string): string | null {
  const m = texto.trim().match(/^(\d{4})[/.-](\d{1,2})$/);
  if (!m) return null;
  const anio = Number(m[1]);
  const mes = Number(m[2]);
  if (!esPeriodoValido(anio, mes)) return null;
  return `${anio}-${String(mes).padStart(2, "0")}`;
}

function periodoEnRango(ym: string, min?: string, max?: string): boolean {
  const minYm = min?.slice(0, 7);
  const maxYm = max?.slice(0, 7);
  if (minYm && ym < minYm) return false;
  if (maxYm && ym > maxYm) return false;
  return true;
}

export interface MonthPickerValorOptions {
  min?: string;
  max?: string;
  clearable?: boolean;
  disabled?: boolean;
  onInvalidChange?: (invalid: boolean) => void;
}

export function useMonthPickerMxValor(
  value: string,
  onChange: (v: string) => void,
  options: MonthPickerValorOptions = {},
) {
  const { min, max, clearable = true, disabled = false, onInvalidChange } = options;
  const [text, setText] = useState(() => ymADisplay(value));
  const [invalid, setInvalid] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const purgingRef = useRef(false);
  const onInvalidChangeRef = useRef(onInvalidChange);

  if (disabled && (invalid || text !== ymADisplay(value))) {
    setText(ymADisplay(value));
    setInvalid(false);
  }

  useEffect(() => {
    onInvalidChangeRef.current = onInvalidChange;
  }, [onInvalidChange]);

  useEffect(() => {
    onInvalidChangeRef.current?.(invalid);
  }, [invalid]);

  useEffect(() => {
    if (purgingRef.current) {
      purgingRef.current = false;
      if (!value) return;
    }
    if (document.activeElement !== inputRef.current) {
      setText(ymADisplay(value));
      setInvalid(false);
    }
  }, [value]);

  const purgarSiAplica = useCallback(() => {
    if (value && clearable) {
      purgingRef.current = true;
      onChange("");
    }
  }, [clearable, onChange, value]);

  const emitir = useCallback((ym: string) => {
    if (!periodoEnRango(ym, min, max)) {
      setText(ymADisplay(ym));
      setInvalid(true);
      purgarSiAplica();
      return;
    }
    purgingRef.current = false;
    setText(ymADisplay(ym));
    setInvalid(false);
    if (ym !== value) onChange(ym);
  }, [max, min, onChange, purgarSiAplica, value]);

  const commit = useCallback((raw: string) => {
    if (disabled) return;
    const trimmed = raw.trim();
    if (!trimmed) {
      purgingRef.current = false;
      setInvalid(false);
      if (!clearable) setText(ymADisplay(value));
      else if (value) onChange("");
      return;
    }
    const ym = parsearPeriodo(trimmed);
    if (ym) { emitir(ym); return; }
    setInvalid(true);
    purgarSiAplica();
  }, [clearable, disabled, emitir, onChange, purgarSiAplica, value]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (disabled) return;
    const masked = aplicarMascaraPeriodo(e.target.value);
    setText(masked);
    purgingRef.current = false;
    if (invalid) setInvalid(false);
    if (masked.length === 7) {
      const ym = parsearPeriodo(masked);
      if (ym) emitir(ym);
    } else if (masked.length === 0 && value && clearable) {
      onChange("");
    }
  };

  /** Pegado tolerante (v13.823.290): `MM/AAAA`, `YYYY-MM`, fecha completa. */
  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    e.preventDefault();
    const pegado = e.clipboardData.getData("text").trim();
    if (!pegado) return;
    const ym = parsearPeriodo(pegado)
      ?? parsearIsoPeriodo(pegado)
      ?? parseFlexible(pegado)?.slice(0, 7)
      ?? null;
    if (ym) { emitir(ym); return; }
    setInvalid(true);
    purgarSiAplica();
  };

  const limpiar = () => {
    if (!clearable || disabled) return;
    purgingRef.current = false;
    setText("");
    setInvalid(false);
    onChange("");
  };

  return { text, invalid, inputRef, commit, handleChange, handlePaste, emitir, limpiar };
}
