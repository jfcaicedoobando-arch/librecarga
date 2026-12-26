/**
 * Estado y handlers de valor de `DatePickerMx` (texto visible ↔ ISO),
 * extraídos del componente para respetar el límite Power of 10
 * (≤200 líneas por archivo).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { MENSAJE_FECHA_INVALIDA } from "@/components/ui/picker-mx-shell";
import {
  applyMaskTyping, caretTrasMascara, isoToDisplay, parseDisplay, parseFlexible,
} from "./date-picker-mx-helpers";
import { validarRangoIso } from "./date-picker-mx-rango";

interface Params {
  value: string;
  onChange: (iso: string) => void;
  min?: string;
  max?: string;
  disabled?: boolean;
  readOnly?: boolean;
  allowClear?: boolean;
  onInvalidChange?: (invalid: boolean) => void;
}

export function useDatePickerMxValor({
  value, onChange, min, max, disabled, readOnly, allowClear = true, onInvalidChange,
}: Params) {
  const [text, setText] = useState<string>(() => isoToDisplay(value));
  const [internalError, setInternalError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const purgingInvalidRef = useRef(false);
  const onInvalidChangeRef = useRef(onInvalidChange);

  const invalid = Boolean(internalError);

  // Si se pierde el permiso se descarta el borrador antes de pintar el control bloqueado.
  if ((readOnly || disabled) && (open || internalError || text !== isoToDisplay(value))) {
    setOpen(false);
    setText(isoToDisplay(value));
    setInternalError(null);
  }

  useEffect(() => {
    onInvalidChangeRef.current = onInvalidChange;
  }, [onInvalidChange]);

  useEffect(() => {
    onInvalidChangeRef.current?.(invalid);
  }, [invalid]);

  useEffect(() => {
    if (purgingInvalidRef.current) {
      purgingInvalidRef.current = false;
      if (!value) return;
    }
    if (document.activeElement !== inputRef.current) {
      setText(isoToDisplay(value));
      setInternalError(null);
    }
  }, [value]);

  useEffect(() => {
    if (purgingInvalidRef.current && value) {
      purgingInvalidRef.current = false;
    }
  });

  useEffect(() => {
    if (disabled || readOnly || !value) return;
    const rangoError = validarRangoIso(value, min, max);
    if (rangoError) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- mantiene el mensaje de rango al purgar un valor existente (B-038)
      setInternalError(rangoError);
      if (allowClear) {
        purgingInvalidRef.current = true;
        onChange("");
      }
    } else {
      setInternalError((prev) => (prev && prev !== MENSAJE_FECHA_INVALIDA ? null : prev));
    }
  }, [value, min, max, disabled, readOnly, allowClear, onChange]);

  const purgeForInvalid = useCallback(() => {
    if (value && allowClear) {
      purgingInvalidRef.current = true;
      onChange("");
    }
  }, [allowClear, onChange, value]);

  const emitIfValid = useCallback((iso: string): boolean => {
    const rangoError = validarRangoIso(iso, min, max);
    if (rangoError) {
      setInternalError(rangoError);
      // B-038 (v13.320.48): si el ISO cae fuera de rango, purgar el valor
      // controlado del padre para que RHF/Zod detecten fecha vacía en lugar de
      // arrastrar la ISO stale (que pasaba validación silenciosamente).
      purgeForInvalid();
      return false;
    }
    purgingInvalidRef.current = false;
    setInternalError(null);
    if (iso !== value) onChange(iso);
    return true;
  }, [min, max, onChange, purgeForInvalid, value]);

  const commit = useCallback((raw: string) => {
    if (readOnly || disabled) return;
    const trimmed = raw.trim();
    if (!trimmed) {
      purgingInvalidRef.current = false;
      setInternalError(null);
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
    setInternalError(MENSAJE_FECHA_INVALIDA);
    // B-038: texto no parseable — purgar valor previo para no dejar ISO stale.
    purgeForInvalid();
  }, [allowClear, disabled, emitIfValid, onChange, purgeForInvalid, readOnly, value]);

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
    purgingInvalidRef.current = false;
    if (internalError) setInternalError(null);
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
    setInternalError(MENSAJE_FECHA_INVALIDA);
    purgeForInvalid();
  };

  const limpiar = () => {
    if (!allowClear) return;
    purgingInvalidRef.current = false;
    setText("");
    setInternalError(null);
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
    text, invalid, internalError, open, setOpen, inputRef,
    commit, handleChange, handlePaste, clear, onPick, onCalendarClear: limpiar,
  };
}
