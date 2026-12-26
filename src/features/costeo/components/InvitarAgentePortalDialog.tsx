/**
 * Diálogo para invitar a un agente de carga al Portal del Agente.
 *
 * Dos modos:
 *  - "email": dispara correo de invitación / reset password (default).
 *  - "password": el admin asigna la contraseña directamente y luego la
 *    comparte por el canal que sea (WeChat, WhatsApp). Útil porque a los
 *    a agentes internacionales muchas veces no les llega el correo.
 *
 * Llama a la edge function `user-management` con action `invite-agente`.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { COPY_VALIDACION } from "@/lib/copy/publicoCopy";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Send } from "lucide-react";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { useOrganization } from "@/lib/contexts/OrganizationContext";
import { InvitarAgenteCredencialesView } from "./InvitarAgenteCredencialesView";
import { InvitarAgentePasswordTab } from "./InvitarAgentePasswordTab";
import { generarPasswordSegura } from "../utils/generarPasswordSegura";
import { inviteAgentePortal } from "../services/inviteAgentePortal";
import type { AgenteRow } from "./CosteoAgentesTable";
import { getErrorMessage } from "@/lib/errors";

interface Props {
  agente: AgenteRow | null;
  onOpenChange: (open: boolean) => void;
}

type Mode = "email" | "password";

export function InvitarAgentePortalDialog({ agente, onOpenChange }: Props) {
  const { organizationId } = useOrganization();
  const [mode, setMode] = useState<Mode>("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [credencialesCreadas, setCredencialesCreadas] = useState<{ email: string; password: string } | null>(null);

  const reset = () => {
    setEmail(""); setPassword(""); setShowPassword(false); setMode("email"); setCredencialesCreadas(null);
  };
  const handleClose = (open: boolean) => { if (!open) reset(); onOpenChange(open); };

  const handleInvite = async () => {
    if (!agente || !organizationId) return;
    if (!email.includes("@")) return notifyError(undefined, { title: COPY_VALIDACION.correoInvalido });
    if (mode === "password" && password.length < 8) {
      return notifyError(undefined, { title: "La contraseña debe tener al menos 8 caracteres" });
    }
    setPending(true);
    try {
      const data = await inviteAgentePortal({
        email, agente_id: agente.id, organization_id: organizationId, mode, password,
      });
      if (mode === "password") {
        setCredencialesCreadas({ email, password });
        notifySuccess(undefined, { title: "Cuenta creada con contraseña", description: "Copia las credenciales antes de cerrar." });
        return;
      }
      notifySuccess(undefined, { title: data.is_new ? "Invitación enviada al agente" : "Usuario existente vinculado" });
      reset();
      onOpenChange(false);
    } catch (err) {
      notifyError(undefined, { title: "No se pudo invitar al agente", description: getErrorMessage(err), error: err, method: "INVITE_AGENTE" });
    } finally {
      setPending(false);
    }
  };

  if (credencialesCreadas) {
    return (
      <InvitarAgenteCredencialesView
        email={credencialesCreadas.email}
        password={credencialesCreadas.password}
        onClose={() => handleClose(false)}
      />
    );
  }

  return (
    <FormDialogShell
      open={!!agente}
      onOpenChange={handleClose}
      busy={pending}
      isDirty={!credencialesCreadas && (email.trim().length > 0 || password.length > 0)}
      icon={Send}
      title="Invitar agente al Portal"
      description={
        agente
          ? `Da acceso a ${agente.nombre} para subir tarifas y carta garantía desde el Portal del Agente.`
          : ""
      }
      size="md"
      footer={
        <>
          <FormDialogCancelarBoton onCancelar={() => handleClose(false)} disabled={pending} />
          <Button
            onClick={handleInvite}
            disabled={!email || pending || (mode === "password" && password.length < 8)} loading={pending}>
            {mode === "password" ? "Crear cuenta" : "Enviar invitación"}
          </Button>
        </>
      }
    >
      <Tabs value={mode} onValueChange={(v) => setMode(v as Mode)}>
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="email">Enviar por email</TabsTrigger>
          <TabsTrigger value="password">Asignar contraseña</TabsTrigger>
        </TabsList>

        <TabsContent value="email" className="space-y-3 pt-4">
          <div className="space-y-2">
            <Label htmlFor="invitar-agente-email-tab">Email del agente</Label>
            <Input
              id="invitar-agente-email-tab"
              type="email"
              placeholder="contacto@agente.com"
              value={email}
              disabled={pending}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <p className="text-body-sm text-muted-foreground">
            Se enviará un correo para que establezca su contraseña. Si no
            le llega el correo, usa <strong>Asignar contraseña</strong>.
          </p>
        </TabsContent>

        <InvitarAgentePasswordTab
          email={email}
          password={password}
          showPassword={showPassword}
          onEmailChange={setEmail}
          onPasswordChange={setPassword}
          onToggleShow={() => setShowPassword((v) => !v)}
          onGenerate={() => {
            setPassword(generarPasswordSegura());
            setShowPassword(true);
          }}
        />

      </Tabs>
    </FormDialogShell>
  );
}
