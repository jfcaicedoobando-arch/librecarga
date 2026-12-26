/**
 * Captura por teclado de `DateTimePickerMx`: texto `DD/MM/AAAA HH:MM`
 * ↔ valor `YYYY-MM-DDTHH:mm`.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { caretTrasMascara, parseDisplay, parseFlexible } from "./date-picker-mx-helpers";

export const HORA_DEFAULT = "09:00";

/** `YYYY-MM-DDTHH:mm` → `DD/MM/AAAA HH:MM`. */
export function valorADisplay(v: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(v)) return "";
  const fecha = `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}`;
  const hora = v.slice(11, 16);
  return hora ? `${fecha} ${hora}` : fecha;
}

/** Máscara `DD/MM/AAAA HH:MM` a partir de los dígitos capturados. */
export function aplicarMascaraFechaHora(raw: string): string {
  const d = raw.replace(/\D/g, "").slice(0, 12);
  let out = d.slice(0, 2);
  if (d.length > 2) out += `/${d.slice(2, 4)}`;
  if (d.length > 4) out += `/${d.slice(4, 8)}`;
  if (d.length > 8) out += ` ${d.slice(8, 10)}`;
  if (d.length > 10) out += `:${d.slice(10, 12)}`;
  return out;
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

export interface DateTimePickerValorOptions {
  disabled: boolean;
  readOnly?: boolean;
  allowClear?: boolean;
  min?: string;
  max?: string;
}

function enRango(dt: string, min?: string, max?: string): boolean {
  const cmpMin = min ? (min.length === 10 ? `${min}T00:00` : min.slice(0, 16)) : undefined;
  const cmpMax = max ? (max.length === 10 ? `${max}T23:59` : max.slice(0, 16)) : undefined;
  if (cmpMin && dt < cmpMin) return false;
  if (cmpMax && dt > cmpMax) return false;
  return true;
}

export function useDateTimePickerMxValor(
  value: string,
  onChange: (v: string) => void,
  options: DateTimePickerValorOptions,
) {
  const { disabled, readOnly = false, allowClear = true, min, max } = options;
  const bloqueado = disabled || readOnly;
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(() => valorADisplay(value));
  const [invalid, setInvalid] = useState(false);
  const [horaPendiente, setHoraPendiente] = useState(HORA_DEFAULT);
  const [horaDraft, setHoraDraft] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const purgingRef = useRef(false);

  if (bloqueado && (open || invalid || horaDraft !== null || text !== valorADisplay(value))) {
    setOpen(false);
    setText(valorADisplay(value));
    setInvalid(false);
    setHoraDraft(null);
  }

  useEffect(() => {
    if (purgingRef.current) {
      purgingRef.current = false;
      if (!value) return;
    }
    if (document.activeElement !== inputRef.current) {
      setText(valorADisplay(value));
      setInvalid(false);
      setHoraDraft(null);
    }
  }, [value]);

  const purgarSiAplica = useCallback(() => {
    if (value && allowClear) {
      purgingRef.current = true;
      onChange("");
    }
  }, [allowClear, onChange, value]);

  const emitir = useCallback((v: string) => {
    if (!enRango(v, min, max)) {
      setText(valorADisplay(v));
      setInvalid(true);
      purgarSiAplica();
      return;
    }
    purgingRef.current = false;
    setText(valorADisplay(v));
    setInvalid(false);
    setHoraDraft(null);
    if (v !== value) onChange(v);
  }, [max, min, onChange, purgarSiAplica, value]);

  const commit = useCallback((raw: string) => {
    if (bloqueado) return;
    const trimmed = raw.trim();
    if (!trimmed) {
      purgingRef.current = false;
      setInvalid(false);
      if (!allowClear) setText(valorADisplay(value));
      else if (value) onChange("");
      return;
    }
    const v = parsearFechaHora(trimmed);
    if (v) { emitir(v); return; }
    setInvalid(true);
    purgarSiAplica();
  }, [allowClear, bloqueado, emitir, onChange, purgarSiAplica, value]);

  const colocarCaret = (pos: number) => {
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el && document.activeElement === el) el.setSelectionRange(pos, pos);
    });
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (bloqueado) return;
    const raw = e.target.value;
    const pos = e.target.selectionStart ?? raw.length;
    const alFinal = pos >= raw.length;
    const masked = aplicarMascaraFechaHora(raw);
    setText(masked);
    colocarCaret(alFinal
      ? masked.length
      : caretTrasMascara(masked, raw.slice(0, pos).replace(/\D/g, "").length));
    purgingRef.current = false;
    if (invalid) setInvalid(false);
    if (masked.length === 16) {
      const v = parsearFechaHora(masked);
      if (v) emitir(v);
    } else if (masked.length === 0 && value && allowClear) {
      onChange("");
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    if (bloqueado) return;
    e.preventDefault();
    const pegado = e.clipboardData.getData("text");
    if (!pegado.trim()) return;
    const isoFecha = parseFlexible(pegado);
    if (!isoFecha) { setInvalid(true); purgarSiAplica(); return; }
    const h = pegado.match(/(\d{1,2}):(\d{2})/);
    const hh = h ? Math.min(Number(h[1]), 23) : Number(HORA_DEFAULT.slice(0, 2));
    const mi = h ? Math.min(Number(h[2]), 59) : 0;
    emitir(`${isoFecha}T${String(hh).padStart(2, "0")}:${String(mi).padStart(2, "0")}`);
  };

  const limpiar = () => {
    if (!allowClear || bloqueado) return;
    purgingRef.current = false;
    setText("");
    setInvalid(false);
    setHoraPendiente(HORA_DEFAULT);
    setHoraDraft(null);
    onChange("");
  };

  const iso = /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : "";
  const hora = horaDraft ?? (value.slice(11, 16) || horaPendiente);

  const cambiarHora = (nuevaHora: string) => {
    if (bloqueado) return;
    setHoraPendiente(nuevaHora);
    setHoraDraft(nuevaHora === "" ? "" : null);
    if (iso && nuevaHora) emitir(`${iso}T${nuevaHora}`);
  };

  return {
    text, invalid, open, setOpen, inputRef, iso, hora, cambiarHora,
    commit, handleChange, handlePaste, emitir, limpiar,
  };
}
