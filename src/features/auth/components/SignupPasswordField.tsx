import type { UseFormRegisterReturn } from "react-hook-form";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordStrengthMeter } from "@/components/shared/PasswordStrengthMeter";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/passwords/policy";

interface Props {
  registration: UseFormRegisterReturn;
  password: string;
  error?: string;
  visible: boolean;
  onToggle: () => void;
}

export function SignupPasswordField({ registration, password, error, visible, onToggle }: Props) {
  return (
    <div className="space-y-2">
      <Label htmlFor="signup-password">Contraseña</Label>
      <div className="relative">
        <Input
          id="signup-password"
          type={visible ? "text" : "password"}
          placeholder={`Mínimo ${PASSWORD_MIN} caracteres`}
          autoComplete="new-password"
          spellCheck={false}
          maxLength={PASSWORD_MAX}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "signup-password-error" : undefined}
          className="pr-11"
          {...registration}
        />
        <button
          type="button"
          onClick={onToggle}
          className="absolute right-0 top-1/2 -translate-y-1/2 flex h-11 w-11 md:h-9 md:w-9 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          aria-controls="signup-password signup-password2"
          aria-label={visible ? "Ocultar contraseña" : "Mostrar contraseña"}
          aria-pressed={visible}
        >
          {visible ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
        </button>
      </div>
      {error && (
        <p id="signup-password-error" role="alert" className="text-body-sm text-destructive">
          {error}
        </p>
      )}
      <PasswordStrengthMeter password={password} />
    </div>
  );
}
