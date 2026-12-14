/**
 * Estado y handlers de valor de `DatePickerMx` (texto visible ↔ ISO),
 * extraídos del componente para respetar el límite Power of 10
 * (≤200 líneas por archivo).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  applyMaskTyping, caretTrasMascara, isoToDisplay, parseDisplay, parseFlexible,
} from "./date-picker-mx-helpers";


interface Params {
  value: string;
  onChange: (iso: string) => void;
  min?: string;
  max?: string;
  disabled?: boolean;
  readOnly?: boolean;
  allowClear?: boolean;
}

function isoInRange(iso: string, min?: string, max?: string): boolean {
  if (min && iso < min) return false;
  if (max && iso > max) return false;
  return true;
}

export function useDatePickerMxValor({
  value, onChange, min, max, disabled, readOnly, allowClear = true,
}: Params) {
  const [text, setText] = useState<string>(() => isoToDisplay(value));
  const [invalid, setInvalid] = useState(false);
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Si se pierde el permiso se descarta el borrador antes de pintar el control bloqueado.
  if ((readOnly || disabled) && (open || invalid || text !== isoToDisplay(value))) {
    setOpen(false);
    setText(isoToDisplay(value));
    setInvalid(false);
  }

  useEffect(() => {
    if (document.activeElement !== inputRef.current) {
      setText(isoToDisplay(value));
      setInvalid(false);
    }
  }, [value]);

  const emitIfValid = useCallback((iso: string): boolean => {
    if (!isoInRange(iso, min, max)) {
      setInvalid(true);
      // B-038 (v13.320.48): si el ISO cae fuera de rango, purgar el valor
      // controlado del padre para que RHF/Zod detecten fecha vacía en lugar de
      // arrastrar la ISO stale (que pasaba validación silenciosamente).
      if (value && allowClear) onChange("");
      return false;
    }
    setInvalid(false);
    if (iso !== value) onChange(iso);
    return true;
  }, [allowClear, min, max, onChange, value]);

  const commit = useCallback((raw: string) => {
    if (readOnly || disabled) return;
    const trimmed = raw.trim();
    if (!trimmed) {
      setInvalid(false);
      if (!allowClear) setText(isoToDisplay(value));
      else if (value) onChange("");
      return;
    }
    const strict = parseDisplay(trimmed);
    if (strict) { emitIfValid(strict); return; }
    const flex = parseFlexible(trimmed);
    if (flex) {
      setText(isoToDisplay(flex));
      emitIfValid(flex);
      return;
    }
    setInvalid(true);
    // B-038: texto no parseable — purgar valor previo para no dejar ISO stale.
    if (value && allowClear) onChange("");
  }, [allowClear, disabled, emitIfValid, onChange, readOnly, value]);

  const colocarCaret = (pos: number) => {
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el && document.activeElement === el) el.setSelectionRange(pos, pos);
    });
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (disabled || readOnly) return;
    const raw = e.target.value;
    const pos = e.target.selectionStart ?? raw.length;
    const alFinal = pos >= raw.length;
    // Máscara tolerante: respeta los separadores tecleados (`1/3/2026`).
    // A media captura no se rellena con ceros para no desplazar el cursor.
    const masked = applyMaskTyping(raw, alFinal);
    setText(masked);
    colocarCaret(alFinal
      ? masked.length
      : caretTrasMascara(masked, raw.slice(0, pos).replace(/\D/g, "").length));
    if (invalid) setInvalid(false);
    if (masked.length === 10) {
      const iso = parseDisplay(masked);
      if (iso) emitIfValid(iso);
    } else if (masked.length === 0 && value && allowClear) {
      onChange("");
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    if (disabled || readOnly) return;
    // El pegado SIEMPRE lo maneja el picker: el navegador mutilaría formatos
    // con hora o texto alrededor (v13.823.290).
    e.preventDefault();
    const pegado = e.clipboardData.getData("text");
    if (!pegado.trim()) return;
    const iso = parseFlexible(pegado);
    if (iso) {
      setText(isoToDisplay(iso));
      emitIfValid(iso);
      return;
    }
    setInvalid(true);
    if (value && allowClear) onChange("");
  };


  const limpiar = () => {
    if (!allowClear) return;
    setText("");
    setInvalid(false);
    onChange("");
  };

  const clear = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (disabled || readOnly) return;
    limpiar();
  };

  const onPick = (iso: string) => {
    setText(isoToDisplay(iso));
    emitIfValid(iso);
  };

  return {
    text, invalid, open, setOpen, inputRef,
    commit, handleChange, handlePaste, clear, onPick, onCalendarClear: limpiar,
  };
}
