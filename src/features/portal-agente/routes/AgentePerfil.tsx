/**
 * Perfil del agente: datos de contacto + cambio de contraseña.
 */
import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { PortalPageShell } from "@/components/layout/portal/PortalPageShell";
import { User as UserIcon, Eye, EyeOff } from "lucide-react";
import { actualizarPasswordAgente } from "@/features/portal-agente/services/perfil";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { getErrorMessage } from "@/lib/errors";
import { useAgenteContext } from "@/features/portal-agente/hooks";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { useDocumentTitle } from "@/hooks/shared";

const MIN_PASSWORD = 8;

interface PasswordToggleInputProps {
  id: string;
  value: string;
  disabled: boolean;
  visible: boolean;
  onChange: (value: string) => void;
  onToggle: () => void;
  invalid?: boolean;
  describedBy?: string;
  showLabel: string;
  hideLabel: string;
}

function PasswordToggleInput({
  id, value, disabled, visible, onChange, onToggle, invalid, describedBy, showLabel, hideLabel,
}: PasswordToggleInputProps) {
  return (
    <div className="relative">
      <Input
        id={id}
        name={id}
        type={visible ? "text" : "password"}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="new-password"
        spellCheck={false}
        className="pr-11"
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
      />
      <button
        type="button"
        onClick={onToggle}
        disabled={disabled}
        className="absolute right-0 top-1/2 -translate-y-1/2 flex h-11 w-11 md:h-9 md:w-9 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={visible ? hideLabel : showLabel}
        aria-pressed={visible}
      >
        {visible ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
      </button>
    </div>
  );
}

function AgentePasswordForm() {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const passwordCorta = password.length > 0 && password.length < MIN_PASSWORD;
  const noCoincide = confirmPassword.length > 0 && confirmPassword !== password;
  const puedeGuardar = !pending && password.length >= MIN_PASSWORD && confirmPassword === password;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar) return;
    setPending(true);
    try {
      await actualizarPasswordAgente(password);
      notifySuccess(undefined, { title: "Contraseña actualizada" });
      setPassword("");
      setConfirmPassword("");
      setShowPassword(false);
      setShowConfirmPassword(false);
    } catch (error) {
      notifyError(undefined, { title: "No se pudo cambiar la contraseña", description: getErrorMessage(error), error, method: "AGENTE_CHANGE_PASSWORD" });
    } finally {
      setPending(false);
    }
  };

  return (
    <Card className="p-4 space-y-3">
      <SectionHeading>Cambiar contraseña</SectionHeading>
      <form noValidate onSubmit={handleSubmit} className="space-y-3">
        <div className="space-y-2">
          <Label htmlFor="agente-nueva-password">Nueva contraseña</Label>
          <PasswordToggleInput
            id="agente-nueva-password"
            value={password}
            disabled={pending}
            visible={showPassword}
            onChange={setPassword}
            onToggle={() => setShowPassword((v) => !v)}
            invalid={passwordCorta}
            describedBy={passwordCorta ? "agente-password-ayuda agente-password-error" : "agente-password-ayuda"}
            showLabel="Mostrar contraseña"
            hideLabel="Ocultar contraseña"
          />
          <p id="agente-password-ayuda" className="text-body-sm text-muted-foreground">Mínimo {MIN_PASSWORD} caracteres.</p>
          {passwordCorta && <p id="agente-password-error" role="alert" className="text-body-sm text-destructive">Faltan {MIN_PASSWORD - password.length} caracteres.</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="agente-confirmar-password">Confirmar contraseña</Label>
          <PasswordToggleInput
            id="agente-confirmar-password"
            value={confirmPassword}
            disabled={pending}
            visible={showConfirmPassword}
            onChange={setConfirmPassword}
            onToggle={() => setShowConfirmPassword((v) => !v)}
            invalid={noCoincide}
            describedBy={noCoincide ? "agente-confirmar-error" : undefined}
            showLabel="Mostrar confirmación de contraseña"
            hideLabel="Ocultar confirmación de contraseña"
          />
          {noCoincide && (
            <p id="agente-confirmar-error" role="alert" className="text-body-sm text-destructive">
              Las contraseñas no coinciden.
            </p>
          )}
        </div>
        <Button type="submit" className="min-h-11 sm:min-h-10" disabled={!puedeGuardar} loading={pending}>
          {pending ? "Guardando…" : "Actualizar contraseña"}
        </Button>
        <p role="status" className="text-body-sm text-muted-foreground empty:sr-only">
          {pending ? "Actualizando contraseña…" : ""}
        </p>
      </form>
    </Card>
  );
}

export default function AgentePerfil() {
  useDocumentTitle("Mi perfil");
  const { data: ctx } = useAgenteContext();

  return (
    <PortalPageShell
      className="max-w-xl"
      icon={<UserIcon className="h-6 w-6 text-accent" />}
      title="Mi perfil"
      description="Datos de tu cuenta de agente y cambio de contraseña."
    >

      <Card className="p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-body">
          <div>
            <p className="text-label text-muted-foreground">Agente</p>
            <p className="font-medium">{ctx?.agenteNombre ?? "—"}</p>
          </div>
          <div>
            <p className="text-label text-muted-foreground">Email</p>
            <p className="font-medium font-mono break-all">{ctx?.email ?? "—"}</p>
          </div>
        </div>
      </Card>

      <AgentePasswordForm />
    </PortalPageShell>
  );
}
