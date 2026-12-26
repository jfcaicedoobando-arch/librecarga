/**
 * Estilos compartidos por los pickers de fecha localizados (MX) para que
 * `DatePickerMx`, `DateTimePickerMx` y `MonthPickerMx` muestren exactamente el
 * mismo aspecto en los estados vacío / deshabilitado / con error.
 *
 * v13.389.3 — antes cada picker tenía su propio trigger: los de mes y
 * fecha-hora usaban `Button variant="outline"` (sin estados de error ni
 * deshabilitado), por lo que un formulario podía verse inconsistente.
 *
 * v13.430.0 — el trigger consume `field.tokens.ts`, así que el alto, el hover y
 * el anillo de foco son idénticos a `Input`, `Textarea` y `SelectTrigger`.
 */
import { cn } from "@/lib/utils";
import { FIELD_ERROR_CLASS, FIELD_HEIGHT_CLASS, FIELD_STATE_WITHIN_CLASS } from "./field.tokens";

/** Placeholder canónico de los pickers de sólo fecha. */
export const PLACEHOLDER_FECHA = "DD/MM/AAAA";
/** Placeholder canónico del picker de fecha + hora. */
export const PLACEHOLDER_FECHA_HORA = "DD/MM/AAAA HH:MM";
/** Placeholder canónico del selector de periodo mensual. */
export const PLACEHOLDER_PERIODO = "Ej. Agosto 2026";

/** Mensaje por defecto cuando el texto capturado no es una fecha válida. */
export const MENSAJE_FECHA_INVALIDA = "Fecha inválida. Usa DD/MM/AAAA.";

export interface PickerTriggerState {
  showError?: boolean;
  disabled?: boolean;
  /** Sin valor: el texto se muestra atenuado (placeholder). */
  empty?: boolean;
}

/** Clases del contenedor/trigger de un picker MX. */
export function pickerTriggerClass({ showError, disabled, empty }: PickerTriggerState): string {
  return cn(
    "inline-flex w-full items-center gap-0.5 md:gap-1 rounded-md border border-input bg-background px-2.5 md:px-3 text-body shadow-xs",
    FIELD_HEIGHT_CLASS,
    FIELD_STATE_WITHIN_CLASS,
    showError && "border-destructive focus-within:border-destructive focus-within:ring-destructive/40",
    disabled && "cursor-not-allowed bg-muted opacity-50",
    empty && "text-muted-foreground",
  );
}

/** Clases del texto de error debajo de un picker MX. */
export const pickerErrorClass = FIELD_ERROR_CLASS;

/**
 * Clases del contenedor externo (trigger + mensaje de error).
 * `w-full` asegura que todos los pickers ocupen el ancho de su celda/campo,
 * igual en páginas y en modales; un `w-40`/`w-[180px]` en la prop `className`
 * lo sigue sobreescribiendo vía tailwind-merge.
 */
export const pickerRootClass = "flex w-full min-w-0 flex-col gap-1";

/** Clases del icono de calendario (idéntico en los tres pickers). */
export const pickerIconClass = "size-4 shrink-0 opacity-70";

/** Clases del botón/afordancia para limpiar el valor. */
export const pickerClearClass =
  "inline-flex size-11 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring md:size-auto md:p-0.5";

/** Clases del icono (X) del botón de limpiar. */
export const pickerClearIconClass = "h-3.5 w-3.5";

/**
 * Clases del aviso ámbar (día inhábil). No es un error: la fecha se guarda.
 * v13.614.0 — usa el token semántico `warning`, nunca un color hardcodeado.
 */
export const pickerAvisoClass = "text-body-sm text-warning";

/** Ayuda de teclado que se muestra como `title` de los pickers con captura. */
export const PICKER_AYUDA_TECLADO =
  "Teclea la fecha (13/03/2026 o 13032026) o pégala · T = hoy · ↑ ↓ ajusta · ← → cambia de segmento · F4 abre el calendario";

