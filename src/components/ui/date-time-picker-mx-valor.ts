/**
 * Captura por teclado de `DateTimePickerMx`: texto `DD/MM/AAAA HH:MM`
 * ↔ valor `YYYY-MM-DDTHH:mm`.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { caretTrasMascara, parseFlexible } from "./date-picker-mx-helpers";
import {
  HORA_DEFAULT, MENSAJE_FECHA_HORA_INVALIDA, aplicarMascaraFechaHora,
  parsearFechaHora, validarRangoFechaHora, valorADisplay,
} from "./date-time-picker-mx-helpers";

export {
  HORA_DEFAULT, MENSAJE_FECHA_HORA_INVALIDA, aplicarMascaraFechaHora,
  parsearFechaHora, valorADisplay,
};

export interface DateTimePickerValorOptions {
  disabled: boolean;
  readOnly?: boolean;
  allowClear?: boolean;
  min?: string;
  max?: string;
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
  const [internalError, setInternalError] = useState<string | null>(null);
  const [horaPendiente, setHoraPendiente] = useState(HORA_DEFAULT);
  const [horaDraft, setHoraDraft] = useState<string | null>(null);
  const [fechaDraft, setFechaDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const purgingRef = useRef(false);
  const invalid = Boolean(internalError);

  if (bloqueado && (open || internalError || horaDraft !== null || fechaDraft || text !== valorADisplay(value))) {
    setOpen(false);
    setText(valorADisplay(value));
    setInternalError(null);
    setHoraDraft(null);
    setFechaDraft("");
  }

  useEffect(() => {
    if (purgingRef.current) {
      purgingRef.current = false;
      if (!value) return;
    }
    if (document.activeElement !== inputRef.current) {
      setText(valorADisplay(value));
      setInternalError(null);
      setHoraDraft(null);
      setFechaDraft("");
    }
  }, [value]);

  const purgarSiAplica = useCallback(() => {
    if (value && allowClear) { purgingRef.current = true; onChange(""); }
  }, [allowClear, onChange, value]);

  const emitir = useCallback((v: string) => {
    const rangoError = validarRangoFechaHora(v, min, max);
    if (rangoError) {
      setText(valorADisplay(v));
      setInternalError(rangoError);
      setFechaDraft(v.slice(0, 10));
      purgarSiAplica();
      return;
    }
    purgingRef.current = false;
    setText(valorADisplay(v));
    setInternalError(null);
    setHoraDraft(null);
    setFechaDraft("");
    if (v !== value) onChange(v);
  }, [max, min, onChange, purgarSiAplica, value]);

  const commit = useCallback((raw: string) => {
    if (bloqueado) return;
    const trimmed = raw.trim();
    if (!trimmed) {
      purgingRef.current = false;
      setInternalError(null);
      setFechaDraft("");
      if (!allowClear) setText(valorADisplay(value));
      else if (value) onChange("");
      return;
    }
    const v = parsearFechaHora(trimmed);
    if (v) { emitir(v); return; }
    setInternalError(MENSAJE_FECHA_HORA_INVALIDA);
    setFechaDraft("");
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
    if (internalError) setInternalError(null);
    if (masked.length === 16) {
      const v = parsearFechaHora(masked);
      if (v) emitir(v);
    } else if (masked.length === 0 && value && allowClear) {
      setFechaDraft("");
      onChange("");
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    if (bloqueado) return;
    e.preventDefault();
    const pegado = e.clipboardData.getData("text");
    if (!pegado.trim()) return;
    const isoFecha = parseFlexible(pegado);
    if (!isoFecha) {
      setInternalError(MENSAJE_FECHA_HORA_INVALIDA);
      setFechaDraft("");
      purgarSiAplica();
      return;
    }
    const h = pegado.match(/(\d{1,2}):(\d{2})/);
    const hh = h ? Math.min(Number(h[1]), 23) : Number(HORA_DEFAULT.slice(0, 2));
    const mi = h ? Math.min(Number(h[2]), 59) : 0;
    emitir(`${isoFecha}T${String(hh).padStart(2, "0")}:${String(mi).padStart(2, "0")}`);
  };

  const limpiar = () => {
    if (!allowClear || bloqueado) return;
    purgingRef.current = false;
    setText("");
    setInternalError(null);
    setHoraPendiente(HORA_DEFAULT);
    setHoraDraft(null);
    setFechaDraft("");
    onChange("");
  };

  const iso = /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : "";
  const hora = horaDraft ?? (value.slice(11, 16) || horaPendiente);

  const cambiarHora = (nuevaHora: string) => {
    if (bloqueado) return;
    setHoraPendiente(nuevaHora);
    setHoraDraft(nuevaHora === "" ? "" : null);
    const baseFecha = iso || fechaDraft;
    if (baseFecha && nuevaHora) emitir(`${baseFecha}T${nuevaHora}`);
  };

  return {
    text, invalid, internalError, open, setOpen, inputRef, iso, hora, cambiarHora,
    commit, handleChange, handlePaste, emitir, limpiar,
  };
}
