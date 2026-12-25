import { useId } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Hint } from "@/components/ui/hint";
import { Popover, PopoverAnchor } from "@/components/ui/popover";
import { isoToDisplay } from "./date-picker-mx-helpers";
import { useDatePickerMxValor } from "./date-picker-mx-valor";
import {
  DatePickerMxCalendarContent, DatePickerMxCalendarTrigger,
} from "./date-picker-mx-calendar";
import { manejarTeclaFecha } from "./date-picker-mx-keys";
import { PATRON_FECHA } from "./date-picker-mx-segmentos";
import { manejarAtajosSegmento } from "./date-picker-mx-teclado";
import { motivoInhabilMx } from "@/lib/date/festivosMx";
import {
  MENSAJE_FECHA_INVALIDA, PICKER_AYUDA_TECLADO, PLACEHOLDER_FECHA, pickerAvisoClass,
  pickerClearClass, pickerClearIconClass, pickerErrorClass, pickerRootClass, pickerTriggerClass,
} from "@/components/ui/picker-mx-shell";

interface DatePickerMxAria {
  "aria-label"?: string;
  "aria-required"?: boolean;
  "aria-describedby"?: string;
}

export interface DatePickerMxProps extends DatePickerMxAria {
  /** ISO date string YYYY-MM-DD (o vacío) */
  value: string;
  onChange: (iso: string) => void;
  placeholder?: string;
  className?: string;
  title?: string;
  /** Nombre accesible del botón de calendario en formularios con varias fechas. */
  calendarLabel?: string;
  disabled?: boolean;
  readOnly?: boolean;
  /** Mantiene la última fecha válida cuando el control representa un rango obligatorio. */
  allowClear?: boolean;
  min?: string;
  max?: string;
  /** Límites del calendario cuando el formulario valida por separado las fechas tecleadas. */
  calendarMin?: string;
  calendarMax?: string;
  errorText?: string | null;
  /** Notifica cuando el control tiene error interno de formato o rango. */
  onInvalidChange?: (invalid: boolean) => void;
  id?: string;
  name?: string;
  /** Enfoca el campo al montar (primer campo de un modal, p. ej.). */
  autoFocus?: boolean;
  /** Aviso ámbar (sin bloquear) si cae en fin de semana o festivo oficial. */
  avisarInhabil?: boolean;
}

/**
 * DatePicker localizado para México (formato DD/MM/YYYY visible, valor ISO).
 * Permite capturar la fecha con teclado (máscara tolerante a separadores),
 * pegar formatos flexibles (D/M/YYYY, ISO, "13 de marzo de 2026") o
 * seleccionarla del calendario (`Alt+Flecha abajo` / `F4`).
 */
export function DatePickerMx({
  value, onChange, placeholder = PLACEHOLDER_FECHA, className, title, calendarLabel,
  disabled = false, readOnly = false, allowClear = true, min, max, calendarMin, calendarMax,
  errorText, onInvalidChange, id, name, autoFocus = false, avisarInhabil = false,
  "aria-label": ariaLabel, "aria-describedby": ariaDescribedBy, "aria-required": ariaRequired,
}: DatePickerMxProps) {
  const autoErrorId = useId();
  const errorId = id ? `${id}-error` : autoErrorId;
  const avisoId = `${id ?? autoErrorId}-aviso`;
  const {
    text, invalid, internalError, open, setOpen, inputRef,
    commit, handleChange, handlePaste, clear, onPick, onCalendarClear,
  } = useDatePickerMxValor({
    value, onChange, min, max, disabled, readOnly, allowClear, onInvalidChange,
  });

  const showError = invalid || !!errorText;
  const aviso = !showError && avisarInhabil && value ? motivoInhabilMx(value) : null;
  const describedBy = [showError ? errorId : null, aviso ? avisoId : null, ariaDescribedBy]
    .filter(Boolean).join(" ") || undefined;
  const isOpen = open && !readOnly && !disabled;

  return (
    <div className={cn(pickerRootClass, className)}>
      <Popover
        open={isOpen}
        onOpenChange={(o) => {
          if (disabled || readOnly) return;
          setOpen(o);
          if (!o) inputRef.current?.focus();
        }}
      >
        <Hint
          label={title ?? PICKER_AYUDA_TECLADO}
          suppressed={isOpen}
          className="max-w-[min(24rem,calc(100vw-2rem))] whitespace-normal [overflow-wrap:anywhere]"
        >
          <PopoverAnchor asChild>
            <div
              role="group"
              aria-label={title}
              aria-disabled={disabled || undefined}
              className={cn(pickerTriggerClass({ showError, disabled }))}
            >
              {/* v13.550.0 — el input va PRIMERO en el DOM: al tabular el foco cae
                  directo en la captura de la fecha y no en el icono del calendario. */}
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
                // v13.823.290 — al enfocar se selecciona TODO: el primer dígito
                // reinicia la captura y se puede teclear la fecha corrida encima.
                onFocus={() => inputRef.current?.select()}
                onKeyDown={(e) => {
                  const consumida = manejarTeclaFecha(e, {
                    open: isOpen,
                    setOpen,
                    commit: () => commit(text),
                    pendiente: text !== isoToDisplay(value),
                    disabled,
                    readOnly,
                  });
                  if (consumida) return;
                  manejarAtajosSegmento(e, {
                    patron: PATRON_FECHA,
                    base: value,
                    min,
                    max,
                    aplicar: onPick,
                    inputRef,
                    disabled,
                    readOnly,
                  });
                }}
                onPaste={handlePaste}
                onBlur={() => commit(text)}
                placeholder={placeholder}
                disabled={disabled}
                readOnly={readOnly}
                aria-label={ariaLabel ?? (id ? undefined : title)}
                aria-required={ariaRequired}
                aria-invalid={showError || undefined}
                aria-describedby={describedBy}
                className="flex-1 min-w-0 bg-transparent text-body outline-hidden placeholder:text-muted-foreground disabled:cursor-not-allowed"
              />

              {text && allowClear && !disabled && !readOnly && (
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={clear}
                  className={pickerClearClass}
                  aria-label="Limpiar fecha"
                >
                  <X className={pickerClearIconClass} aria-hidden="true" />
                </button>
              )}

              <DatePickerMxCalendarTrigger
                ariaLabel={calendarLabel}
                disabled={disabled || readOnly}
              />
            </div>
          </PopoverAnchor>
        </Hint>

        <DatePickerMxCalendarContent
          value={value}
          marcarInhabiles={avisarInhabil}
          min={calendarMin ?? min}
          max={calendarMax ?? max}
          onPick={onPick}
          onClear={onCalendarClear}
          onCerrar={() => {
            setOpen(false);
            inputRef.current?.focus();
          }}
        />
      </Popover>

      {showError && (
        <span id={errorId} role="alert" className={pickerErrorClass}>
          {errorText ?? internalError ?? MENSAJE_FECHA_INVALIDA}
        </span>
      )}
      {aviso && (
        <span id={avisoId} role="status" className={pickerAvisoClass}>
          Día inhábil: {aviso}
        </span>
      )}
    </div>
  );
}
