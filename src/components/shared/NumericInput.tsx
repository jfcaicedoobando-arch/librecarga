import { forwardRef, useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface NumericInputProps {
  value: number;
  onChange: (n: number) => void;
  decimals?: boolean;
  /** Precisión fraccionaria del campo; los conceptos fiscales admiten hasta 6. */
  maxDecimals?: number;
  className?: string;
  disabled?: boolean;
  placeholder?: string;
  /** Necesario para ligar la etiqueta (`Label htmlFor`) y la navegación por teclado. */
  id?: string;
  name?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  "aria-required"?: boolean;
  "aria-invalid"?: boolean;
}


/**
 * Input numérico amigable:
 * - `type="text"` con `inputMode` numérico (sin spinners ni scroll-to-change).
 * - Estado de texto interno: permite vaciar el campo y evita "01" al teclear sobre el `0` por defecto.
 * - Auto-select al hacer foco para reemplazar el valor rápidamente.
 * - Al perder foco normaliza (`01` → `1`, `""` → `0`, `.5` → `0.5`).
 */
const NumericInput = forwardRef<HTMLInputElement, NumericInputProps>(
  ({ value, onChange, decimals = false, maxDecimals = 4, className, disabled, placeholder, ...rest }, ref) => {
    const toText = (n: number): string => (n === 0 ? "" : String(n));
    const [text, setText] = useState<string>(toText(value));
    // Ref al último `text` para leer el valor actual dentro del efecto sin
    // volver a dispararlo (evita loop: efecto → setText → efecto).
    const textRef = useRef(text);
    textRef.current = text;

    // Sincronizar cuando el valor cambia externamente (no por el propio input).
    useEffect(() => {
      const t = textRef.current;
      const current = t === "" || t === "." ? 0 : Number(t);
      if (current !== value) setText(toText(value));
    }, [value]);

    // EC-11: acotar dígitos enteros (12) y decimales según el contrato del campo.
    // Evita enteros sin límite que `Number()` convertiría en silencio a 1e20.
    const regex = decimals ? new RegExp(`^\\d{0,12}(\\.\\d{0,${maxDecimals}})?$`) : /^\d{0,12}$/;

    return (
      <Input
        ref={ref}
        {...rest}
        type="text"
        inputMode={decimals ? "decimal" : "numeric"}
        value={text}
        disabled={disabled}
        placeholder={placeholder ?? "0"}

        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          const v = e.target.value;
          if (!regex.test(v)) return;
          setText(v);
          const n = v === "" || v === "." ? 0 : Number(v);
          if (Number.isFinite(n)) onChange(n);
        }}
        onBlur={() => {
          const n = text === "" || text === "." ? 0 : Number(text);
          const normalized = Number.isFinite(n) ? n : 0;
          // El blur sólo normaliza la presentación: las ediciones válidas ya
          // notificaron onChange. No promover valores sugeridos a manuales.
          setText(toText(normalized));
        }}
        className={cn("h-11 md:h-8 text-right tabular-nums", className)}
      />
    );
  },
);
NumericInput.displayName = "NumericInput";

export { NumericInput };

interface NullableNumericInputProps extends Omit<NumericInputProps, "value" | "onChange"> {
  value: number | null | undefined;
  onChange: (n: number | null) => void;
}

/** Variante de `NumericInput` para campos opcionales donde vacío representa `null`. */
export const NullableNumericInput = forwardRef<HTMLInputElement, NullableNumericInputProps>(
  ({ value, onChange, decimals = false, maxDecimals = 4, className, disabled, placeholder, ...rest }, ref) => {
    const normalizedProp = value ?? null;
    const toText = (n: number | null): string => (n === null ? "" : String(n));
    const [text, setText] = useState<string>(toText(normalizedProp));
    const textRef = useRef(text);
    textRef.current = text;

    useEffect(() => {
      const t = textRef.current;
      const current = t === "" ? null : t === "." ? 0 : Number(t);
      if (current !== normalizedProp) setText(toText(normalizedProp));
    }, [normalizedProp]);

    const regex = decimals ? new RegExp(`^\\d{0,12}(\\.\\d{0,${maxDecimals}})?$`) : /^\d{0,12}$/;

    return (
      <Input
        ref={ref}
        {...rest}
        type="text"
        inputMode={decimals ? "decimal" : "numeric"}
        value={text}
        disabled={disabled}
        placeholder={placeholder ?? ""}
        onChange={(e) => {
          const v = e.target.value;
          if (!regex.test(v)) return;
          setText(v);
          if (v === "") {
            onChange(null);
            return;
          }
          const n = v === "." ? 0 : Number(v);
          if (Number.isFinite(n)) onChange(n);
        }}
        onBlur={() => {
          if (text === "" || text === ".") {
            setText("");
            if (text === ".") onChange(null);
            return;
          }
          const n = Number(text);
          setText(Number.isFinite(n) ? String(n) : "");
        }}
        className={cn("h-11 md:h-10 text-right tabular-nums", className)}
      />
    );
  },
);
NullableNumericInput.displayName = "NullableNumericInput";
