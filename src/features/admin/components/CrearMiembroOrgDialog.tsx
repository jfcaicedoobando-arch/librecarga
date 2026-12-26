import { useRef, useState } from "react";
import { esEmailValido, normalizarEmail } from "./usuario/emailUsuario";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { UserPlus, RefreshCw } from "lucide-react";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { useCreateOrgMember } from "@/features/admin/hooks";
import { generarPassword, evaluarFuerza } from "@/lib/passwords/generator";
import type { AppRole } from "@/types/appRole";
import { ASSIGNABLE_ROLES_ADMIN_ORG, ROLE_LABELS } from "@/features/admin/domain/roles/roleCatalog";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  onCreated: () => void;
}

/**
 * Crea un usuario NUEVO directamente dentro de la organización dada.
 * Regla de negocio: un usuario sólo puede pertenecer a una organización,
 * por eso no permitimos "mover" usuarios existentes — siempre se crea uno nuevo.
 */
export default function CrearMiembroOrgDialog({ open, onOpenChange, organizationId, onCreated }: Props) {
  const [email, setEmail] = useState("");
  const [mostrarErrorCorreo, setMostrarErrorCorreo] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const correoInvalido = mostrarErrorCorreo && !esEmailValido(email);
  const [password, setPassword] = useState(() => generarPassword(12));
  const [role, setRole] = useState<AppRole>("coordinador_logistico");

  const createMember = useCreateOrgMember();
  const loading = createMember.isPending;
  const fuerza = evaluarFuerza(password);

  const reset = () => {
    setEmail("");
    setMostrarErrorCorreo(false);
    setPassword(generarPassword(12));
    setRole("coordinador_logistico");
  };

  const handleClose = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (!password || loading) return;
    if (!esEmailValido(email)) {
      setMostrarErrorCorreo(true);
      emailRef.current?.focus();
      return;
    }
    try {
      await createMember.mutateAsync({ organizationId, email: normalizarEmail(email), password, role });
      handleClose(false);
      onCreated();
    } catch {
      // toast lo gestiona el hook
    }
  };

  return (
    <FormDialogShell
      open={open}
      onOpenChange={handleClose}
      isDirty={email.trim().length > 0}
      busy={loading}
      icon={UserPlus}
      title="Crear miembro"
      description="Da de alta un usuario nuevo en esta organización. Recuerda: un usuario sólo puede pertenecer a una organización."
      size="md"
      footer={
        <>
          <FormDialogCancelarBoton onCancelar={() => handleClose(false)} disabled={loading} />
          <Button type="button" onClick={handleSubmit} disabled={!email || !password} loading={loading}>
            Crear miembro
          </Button>
        </>
      }
    >
      <FormDialogSection flat>
        <div className="space-y-1.5">
          <Label htmlFor="crear-miembro-email">Email</Label>
          <Input
            ref={emailRef}
            id="crear-miembro-email"
            name="email"
            aria-invalid={correoInvalido || undefined}
            aria-describedby={correoInvalido ? "crear-miembro-email-error" : undefined}
            type="email"
            spellCheck={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="usuario@empresa.com"
            autoComplete="email"
          />
          {correoInvalido && (
            <p id="crear-miembro-email-error" role="alert" className="text-body-sm text-destructive">
              Captura un correo válido, como usuario@empresa.com.
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="crear-miembro-password">Contraseña temporal</Label>
          <div className="flex gap-2">
            <Input
              id="crear-miembro-password"
              name="password"
              type="text"
              spellCheck={false}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              className="font-mono"
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => setPassword(generarPassword(12))}
              aria-label="Generar nueva contraseña"
            >
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>
          {fuerza.label && (
            <p className="text-body-sm text-muted-foreground">Fuerza: {fuerza.label}</p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="crear-miembro-rol">Rol en la organización</Label>
          <Select value={role} onValueChange={(v) => setRole(v as AppRole)}>
            <SelectTrigger id="crear-miembro-rol"><SelectValue /></SelectTrigger>
            <SelectContent>
              {ASSIGNABLE_ROLES_ADMIN_ORG.map((r) => (
                <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </FormDialogSection>
    </FormDialogShell>
  );
}
