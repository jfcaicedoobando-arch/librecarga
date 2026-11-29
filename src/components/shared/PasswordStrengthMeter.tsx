/**
 * Ola 8 · B2 — Medidor de fuerza de contraseña reutilizable.
 * Antes vivía embebido en el alta de usuarios; ahora lo comparten registro,
 * restablecimiento, cambio propio y alta por admin.
 */
import { useMemo } from "react";
import { evaluarFuerza } from "@/lib/passwords/generator";
import { PASSWORD_HINT } from "@/lib/passwords/policy";
import { cn } from "@/lib/utils";

const BAR_COLOR: Record<number, string> = {
  0: "bg-muted",
  1: "bg-destructive",
  2: "bg-warning",
  3: "bg-info",
  4: "bg-success",
};

const LABEL_COLOR: Record<number, string> = {
  1: "text-destructive",
  2: "text-warning",
  3: "text-info",
  4: "text-success",
};

const FUERZA_DESC: Record<number, string> = {
  1: "agrega mayúsculas, números y símbolos",
  2: "usa al menos 10 caracteres variados",
  3: "segura; 12+ caracteres la fortalecen",
  4: "cumple todos los criterios",
};

interface Props {
  password: string;
  /** Muestra la leyenda con los requisitos mínimos. */
  mostrarHint?: boolean;
}

export function PasswordStrengthMeter({ password, mostrarHint = true }: Props) {
  const fuerza = useMemo(() => evaluarFuerza(password), [password]);

  return (
    <div className="space-y-1" data-testid="password-strength">
      <div
        role="meter"
        aria-label="Fuerza de la contraseña"
        aria-valuemin={0}
        aria-valuemax={4}
        aria-valuenow={fuerza.score}
        aria-valuetext={fuerza.label || "Sin evaluar"}
        className="flex items-center gap-1"
      >
        {[1, 2, 3, 4].map((n) => (
          <span
            key={n}
            aria-hidden="true"
            className={cn(
              "h-1.5 flex-1 rounded-full transition-colors",
              fuerza.score >= n ? BAR_COLOR[fuerza.score] : "bg-muted border border-input/50",
            )}
          />
        ))}
      </div>
      {fuerza.label && (
        <p className="text-body-sm text-muted-foreground">
          Fuerza:{" "}
          <span className={cn("font-semibold", LABEL_COLOR[fuerza.score])}>
            {fuerza.label}
          </span>
          {FUERZA_DESC[fuerza.score] ? ` — ${FUERZA_DESC[fuerza.score]}` : null}
        </p>
      )}
      {mostrarHint && <p className="text-body-sm text-muted-foreground">{PASSWORD_HINT}</p>}
    </div>
  );
}
