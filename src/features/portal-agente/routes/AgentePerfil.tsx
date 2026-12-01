/**
 * Perfil del agente: datos de contacto + cambio de contraseña.
 */
import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/PageHeader";
import { User as UserIcon, Eye, EyeOff } from "lucide-react";
import { actualizarPasswordAgente } from "@/features/portal-agente/services/perfil";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { getErrorMessage } from "@/lib/errors";
import { useAgenteContext } from "@/features/portal-agente/hooks";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { useDocumentTitle } from "@/hooks/shared";

const MIN_PASSWORD = 8;

function AgentePasswordForm() {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const passwordCorta = password.length > 0 && password.length < MIN_PASSWORD;
  const noCoincide = confirmPassword.length > 0 && confirmPassword !== password;
  const puedeGuardar = !pending && password.length >= MIN_PASSWORD && confirmPassword === password;
  const inputType = showPassword ? "text" : "password";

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
          <div className="relative">
            <Input
              id="agente-nueva-password"
              type={inputType}
              value={password}
              disabled={pending}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              className="pr-11"
              aria-invalid={passwordCorta || undefined}
              aria-describedby={passwordCorta ? "agente-password-ayuda agente-password-error" : "agente-password-ayuda"}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              disabled={pending}
              className="absolute right-1 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
              aria-pressed={showPassword}
            >
              {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
            </button>
          </div>
          <p id="agente-password-ayuda" className="text-body-sm text-muted-foreground">Mínimo {MIN_PASSWORD} caracteres.</p>
          {passwordCorta && <p id="agente-password-error" role="alert" className="text-body-sm text-destructive">Faltan {MIN_PASSWORD - password.length} caracteres.</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="agente-confirmar-password">Confirmar contraseña</Label>
          <Input
            id="agente-confirmar-password"
            type={inputType}
            value={confirmPassword}
            disabled={pending}
            onChange={(e) => setConfirmPassword(e.target.value)}
            autoComplete="new-password"
            aria-invalid={noCoincide || undefined}
            aria-describedby={noCoincide ? "agente-confirmar-error" : undefined}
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
    <div className="max-w-xl space-y-6">
      <PageHeader
        icon={<UserIcon className="h-6 w-6 text-accent" />}
        title="Mi perfil"
        description="Datos de tu cuenta de agente y cambio de contraseña."
      />

      <Card className="p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div>
            <p className="text-xs text-muted-foreground">Agente</p>
            <p className="font-medium">{ctx?.agenteNombre ?? "—"}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Email</p>
            <p className="font-medium break-all">{ctx?.email ?? "—"}</p>
          </div>
        </div>
      </Card>

      <AgentePasswordForm />
    </div>
  );
}
