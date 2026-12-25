import { useId, useState } from "react";
import { Calendar as CalendarIcon, X } from "lucide-react";
import {
  Popover, PopoverContent, PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  PICKER_AYUDA_TECLADO, pickerClearClass, pickerClearIconClass,
  pickerErrorClass, pickerIconClass, pickerRootClass, pickerTriggerClass,
} from "@/components/ui/picker-mx-shell";
import { PATRON_PERIODO } from "./date-picker-mx-segmentos";
import { manejarAtajosSegmento } from "./date-picker-mx-teclado";
import { MonthPickerMxPanel } from "./month-picker-mx-panel";
import { Hint } from "@/components/ui/hint";
import { useMonthPickerMxValor, ymADisplay } from "./month-picker-mx-valor";

export interface MonthPickerMxProps {
  /** Valor `YYYY-MM` (o vacío). */
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  title?: string;
  clearable?: boolean;
  disabled?: boolean;
  min?: string;
  max?: string;
  errorText?: string | null;
  id?: string;
}

/**
 * Selector de periodo localizado (captura `MM/AAAA` con teclado numérico).
 *
 * v13.614.0 — antes era sólo un botón con popover: ahora el periodo se puede
 * teclear y soporta los mismos aceleradores que `DatePickerMx`
 * (`T` = mes en curso, `+`/`-` sobre el segmento activo, `←`/`→` para cambiar
 * de segmento, `F4` para abrir la rejilla de meses).
 */
export function MonthPickerMx({
  value, onChange, placeholder = "MM/AAAA", className, title,
  clearable = true, disabled = false, min, max, errorText, id,
}: MonthPickerMxProps) {
  const autoErrorId = useId();
  const errorId = id ? `${id}-error` : autoErrorId;
  const [open, setOpen] = useState(false);
  const {
    text, invalid, inputRef, commit, handleChange, handlePaste, emitir, limpiar,
  } = useMonthPickerMxValor(value, onChange);

  const showError = invalid || !!errorText;

  return (
    <div className={cn(pickerRootClass, className)}>
      <Hint
        label={title ?? PICKER_AYUDA_TECLADO}
        suppressed={open && !disabled}
        className="max-w-[min(24rem,calc(100vw-2rem))] whitespace-normal [overflow-wrap:anywhere]"
      >
      <div
        role="group"
        aria-label={title}
        aria-disabled={disabled || undefined}
        className={cn(pickerTriggerClass({ showError, disabled }))}
      >
        <input
          ref={inputRef}
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={text}
          onChange={handleChange}
          onFocus={(e) => e.currentTarget.select()}
          onPaste={handlePaste}

          onKeyDown={(e) => {
            if (disabled) return;
            if (e.key === "Escape" && open) {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
              return;
            }
            if (e.key === "F4" || (e.altKey && e.key === "ArrowDown")) {
              e.preventDefault();
              setOpen(!open);
              return;
            }
            if (e.key === "Enter") {
              commit(text);
              if (text !== ymADisplay(value)) e.preventDefault();
              return;
            }
            manejarAtajosSegmento(e, {
              patron: PATRON_PERIODO,
              modo: "periodo",
              base: value,
              aplicar: emitir,
              inputRef,
              disabled,
            });
          }}
          onBlur={() => commit(text)}
          placeholder={placeholder}
          disabled={disabled}
          aria-label={id ? undefined : (title ?? placeholder)}
          aria-invalid={showError || undefined}
          aria-describedby={showError ? errorId : undefined}
          maxLength={7}
          className="flex-1 min-w-0 bg-transparent text-body outline-hidden placeholder:text-muted-foreground disabled:cursor-not-allowed"
        />

        {clearable && text && !disabled && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              limpiar();
            }}
            className={pickerClearClass}
            aria-label="Limpiar periodo"
          >
            <X className={pickerClearIconClass} aria-hidden="true" />
          </button>
        )}

        <Popover
          open={open && !disabled}
          onOpenChange={(o) => {
            if (disabled) return;
            setOpen(o);
            if (!o) inputRef.current?.focus();
          }}
        >
          <Hint label="Abrir selector de mes (Alt + Flecha abajo)">
            <PopoverTrigger asChild>
              <button
                type="button"
                tabIndex={-1}
                disabled={disabled}
                aria-label="Abrir selector de mes"
                className="inline-flex size-11 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:hover:bg-transparent md:size-auto md:p-0.5"
              >
                <CalendarIcon className={pickerIconClass} aria-hidden="true" />
              </button>
            </PopoverTrigger>
          </Hint>
          <PopoverContent className="w-64 p-3 pointer-events-auto" align="start">
            <MonthPickerMxPanel
              value={value}
              min={min}
              max={max}
              onSelect={(ym) => {
                emitir(ym);
                setOpen(false);
                inputRef.current?.focus();
              }}
            />
          </PopoverContent>
        </Popover>
      </div>
      </Hint>
      {showError && (
        <span id={errorId} role="alert" className={pickerErrorClass}>
          {errorText ?? "Periodo inválido. Usa MM/AAAA."}
        </span>
      )}
    </div>
  );
}
