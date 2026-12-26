import { useId } from "react";
import { X } from "lucide-react";
import { Popover, PopoverAnchor } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { motivoInhabilMx } from "@/lib/date/festivosMx";
import {
  PLACEHOLDER_FECHA_HORA, pickerAvisoClass, pickerClearClass,
  pickerClearIconClass, pickerErrorClass, pickerRootClass, pickerTriggerClass,
} from "@/components/ui/picker-mx-shell";
import { PATRON_FECHA_HORA } from "./date-picker-mx-segmentos";
import { manejarAtajosSegmento } from "./date-picker-mx-teclado";
import { usePopoverCloseAutoFocus } from "./picker-mx-focus";
import {
  DateTimePickerMxPopoverContent, DateTimePickerMxTrigger,
} from "./date-time-picker-mx-popover";
import {
  HORA_DEFAULT, MENSAJE_FECHA_HORA_INVALIDA, useDateTimePickerMxValor, valorADisplay,
} from "./date-time-picker-mx-valor";

interface DateTimePickerMxAria {
  "aria-label"?: string;
  "aria-required"?: boolean;
  "aria-invalid"?: boolean | "true" | "false";
  "aria-describedby"?: string;
}

export interface DateTimePickerMxProps extends DateTimePickerMxAria {
  /** Valor tipo `datetime-local`: `YYYY-MM-DDTHH:mm` (o vacío). */
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  title?: string;
  disabled?: boolean;
  readOnly?: boolean;
  allowClear?: boolean;
  min?: string;
  max?: string;
  name?: string;
  autoFocus?: boolean;
  errorText?: string | null;
  onInvalidChange?: (invalid: boolean) => void;
  id?: string;
  /** Aviso ámbar (no bloquea) si la fecha cae en fin de semana o festivo oficial. */
  avisarInhabil?: boolean;
}

/**
 * DateTime picker localizado para México (`DD/MM/AAAA HH:MM`).
 */
export function DateTimePickerMx({
  value, onChange, placeholder = PLACEHOLDER_FECHA_HORA, className, title,
  disabled = false, readOnly = false, allowClear = true, min, max, name, autoFocus = false,
  errorText, onInvalidChange, id, avisarInhabil = false,
  "aria-label": ariaLabel, "aria-required": ariaRequired,
  "aria-invalid": ariaInvalid, "aria-describedby": ariaDescribedBy,
}: DateTimePickerMxProps) {
  const autoErrorId = useId();
  const horaId = `${autoErrorId}-hora`;
  const errorId = id ? `${id}-error` : autoErrorId;
  const avisoId = `${id ?? autoErrorId}-aviso`;
  const {
    text, invalid, internalError, open, setOpen, inputRef, iso, fechaActiva, hora, cambiarHora,
    commit, handleChange, handlePaste, emitir, limpiar,
  } = useDateTimePickerMxValor(value, onChange, {
    disabled, readOnly, allowClear, min, max, onInvalidChange,
  });

  const bloqueado = disabled || readOnly;
  const showError = invalid || !!errorText;
  const aviso = !showError && avisarInhabil && iso ? motivoInhabilMx(iso) : null;
  const describedBy = [showError ? errorId : null, aviso ? avisoId : null, ariaDescribedBy]
    .filter(Boolean).join(" ") || undefined;
  const isOpen = open && !bloqueado;
  const onCloseAutoFocus = usePopoverCloseAutoFocus(isOpen, inputRef);

  const emitirFecha = (nuevoIso: string, nuevaHora = hora) => {
    if (!nuevoIso) return;
    emitir(`${nuevoIso}T${nuevaHora || HORA_DEFAULT}`);
  };

  return (
    <div className={cn(pickerRootClass, className)}>
      <Popover
        open={isOpen}
        onOpenChange={(o) => {
          if (bloqueado) return;
          setOpen(o);
        }}
      >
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
                  if (text !== valorADisplay(value)) e.preventDefault();
                  return;
                }
                manejarAtajosSegmento(e, {
                  patron: PATRON_FECHA_HORA,
                  base: iso ? `${iso}T${hora}` : "",
                  min,
                  max,
                  aplicar: (nuevoIso) => nuevoIso.includes("T") ? emitir(nuevoIso) : emitirFecha(nuevoIso),
                  inputRef,
                  disabled,
                  readOnly,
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
              maxLength={16}
              className="flex-1 min-w-0 bg-transparent text-base md:text-body outline-hidden placeholder:text-muted-foreground disabled:cursor-not-allowed"
            />

            {text && allowClear && !bloqueado && (
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  limpiar();
                }}
                className={pickerClearClass}
                aria-label="Limpiar fecha"
              >
                <X className={pickerClearIconClass} aria-hidden="true" />
              </button>
            )}

            <DateTimePickerMxTrigger disabled={bloqueado} suppressed={isOpen} />
          </div>
        </PopoverAnchor>

        <DateTimePickerMxPopoverContent
          horaId={horaId} iso={fechaActiva} hora={hora} min={min} max={max}
          avisarInhabil={avisarInhabil} rangeError={internalError}
          onSelectDate={(nuevoIso) => emitirFecha(nuevoIso)}
          onChangeHora={cambiarHora}
          onDone={() => { setOpen(false); inputRef.current?.focus(); }}
          onCloseAutoFocus={onCloseAutoFocus}
        />
      </Popover>

      {showError && (
        <span id={errorId} role="alert" className={pickerErrorClass}>
          {errorText ?? internalError ?? MENSAJE_FECHA_HORA_INVALIDA}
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
