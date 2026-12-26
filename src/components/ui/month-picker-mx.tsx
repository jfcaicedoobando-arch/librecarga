import { useId, useState } from "react";
import { Calendar as CalendarIcon, X } from "lucide-react";
import {
  Popover, PopoverAnchor, PopoverContent, PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  pickerClearClass, pickerClearIconClass, pickerErrorClass,
  pickerIconClass, pickerRootClass, pickerTriggerClass,
} from "@/components/ui/picker-mx-shell";
import { PATRON_PERIODO } from "./date-picker-mx-segmentos";
import { manejarAtajosSegmento } from "./date-picker-mx-teclado";
import { usePopoverCloseAutoFocus } from "./picker-mx-focus";
import { MonthPickerMxPanel } from "./month-picker-mx-panel";
import { Hint } from "@/components/ui/hint";
import {
  MENSAJE_PERIODO_INVALIDO, useMonthPickerMxValor, ymADisplay,
} from "./month-picker-mx-valor";

interface MonthPickerMxAria {
  "aria-label"?: string;
  "aria-required"?: boolean;
  "aria-invalid"?: boolean | "true" | "false";
  "aria-describedby"?: string;
}

export interface MonthPickerMxProps extends MonthPickerMxAria {
  /** Valor `YYYY-MM` (o vacío). */
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  title?: string;
  clearable?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  autoFocus?: boolean;
  name?: string;
  min?: string;
  max?: string;
  /** Límites visuales del panel cuando el formulario valida el periodo aparte. */
  calendarMin?: string;
  calendarMax?: string;
  errorText?: string | null;
  onInvalidChange?: (invalid: boolean) => void;
  id?: string;
}

/**
 * Selector de periodo localizado (captura `MM/AAAA` con teclado numérico).
 */
export function MonthPickerMx({
  value, onChange, placeholder = "MM/AAAA", className, title,
  clearable = true, disabled = false, readOnly = false, autoFocus = false, name,
  min, max, calendarMin, calendarMax, errorText, onInvalidChange, id,
  "aria-label": ariaLabel, "aria-required": ariaRequired,
  "aria-invalid": ariaInvalid, "aria-describedby": ariaDescribedBy,
}: MonthPickerMxProps) {
  const autoErrorId = useId();
  const errorId = id ? `${id}-error` : autoErrorId;
  const bloqueado = disabled || readOnly;
  const [open, setOpen] = useState(false);
  if (bloqueado && open) setOpen(false);
  const {
    text, invalid, internalError, inputRef, commit, handleChange, handlePaste, emitir, limpiar,
  } = useMonthPickerMxValor(value, onChange, {
    min, max, clearable, disabled, readOnly, onInvalidChange,
  });

  const showError = invalid || !!errorText;
  const isOpen = open && !bloqueado;
  const onCloseAutoFocus = usePopoverCloseAutoFocus(isOpen, inputRef);
  const describedBy = [showError ? errorId : null, ariaDescribedBy]
    .filter(Boolean).join(" ") || undefined;

  return (
    <div className={cn(pickerRootClass, className)}>
      <Popover open={isOpen} onOpenChange={(o) => { if (!bloqueado) setOpen(o); }}>
        <PopoverAnchor asChild>
          <div
            role="group"
            aria-label={title}
            aria-disabled={disabled || undefined}
            className={cn(pickerTriggerClass({ showError, disabled }))}
          >
            <input
              ref={inputRef}
              id={id}
              name={name}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              autoFocus={autoFocus}
              value={text}
              onChange={handleChange}
              onFocus={(e) => e.currentTarget.select()}
              onPaste={handlePaste}
              onKeyDown={(e) => {
                if (bloqueado) return;
                if (e.key === "Escape" && isOpen) {
                  e.preventDefault();
                  e.stopPropagation();
                  setOpen(false);
                  return;
                }
                if (e.key === "F4" || (e.altKey && e.key === "ArrowDown")) {
                  e.preventDefault();
                  setOpen(!isOpen);
                  return;
                }
                if (e.key === "Enter") {
                  commit(text);
                  if (text !== ymADisplay(value)) e.preventDefault();
                  return;
                }
                manejarAtajosSegmento(e, {
                  patron: PATRON_PERIODO, modo: "periodo", base: value, min, max,
                  aplicar: emitir, inputRef, disabled, readOnly,
                });
              }}
              onBlur={() => commit(text)}
              placeholder={placeholder}
              disabled={disabled}
              readOnly={readOnly}
              aria-label={ariaLabel ?? (id ? undefined : (title ?? placeholder))}
              aria-required={ariaRequired}
              aria-invalid={ariaInvalid ?? (showError || undefined)}
              aria-describedby={describedBy}
              aria-haspopup="dialog"
              aria-expanded={isOpen}
              maxLength={7}
              className="flex-1 min-w-0 bg-transparent text-base md:text-body outline-hidden placeholder:text-muted-foreground disabled:cursor-not-allowed"
            />
            {clearable && text && !bloqueado && (
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => { e.stopPropagation(); e.preventDefault(); limpiar(); }}
                className={pickerClearClass}
                aria-label="Limpiar periodo"
              >
                <X className={pickerClearIconClass} aria-hidden="true" />
              </button>
            )}
            <Hint
              label="Abrir selector de mes (Alt + Flecha abajo)"
              suppressed={isOpen}
              className="max-w-[min(24rem,calc(100vw-2rem))] whitespace-normal [overflow-wrap:anywhere]"
            >
              <PopoverTrigger asChild>
                <button
                  type="button"
                  tabIndex={-1}
                  disabled={bloqueado}
                  aria-label="Abrir selector de mes"
                  className="inline-flex w-9 h-11 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:hover:bg-transparent md:size-auto md:p-0.5"
                >
                  <CalendarIcon className={pickerIconClass} aria-hidden="true" />
                </button>
              </PopoverTrigger>
            </Hint>
          </div>
        </PopoverAnchor>
        <PopoverContent
          className="w-64 p-3 pointer-events-auto"
          align="start"
          onEscapeKeyDown={() => inputRef.current?.focus()}
          onCloseAutoFocus={onCloseAutoFocus}
        >
          <MonthPickerMxPanel
            value={value}
            min={calendarMin ?? min}
            max={calendarMax ?? max}
            onSelect={(ym) => {
              emitir(ym);
              setOpen(false);
              inputRef.current?.focus();
            }}
          />
        </PopoverContent>
      </Popover>
      {showError && (
        <span id={errorId} role="alert" className={pickerErrorClass}>
          {errorText ?? internalError ?? MENSAJE_PERIODO_INVALIDO}
        </span>
      )}
    </div>
  );
}
