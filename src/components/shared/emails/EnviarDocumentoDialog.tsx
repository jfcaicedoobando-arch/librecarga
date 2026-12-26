/**
 * Diálogo de correo con destinatarios y copias editables.
 * La copia automática se limita a contactos registrados cuando el flujo lo exige.
 */
import { useMemo, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Send } from "lucide-react";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { getSessionCacheGeneration, subscribeSessionCacheGeneration } from "@/lib/auth/sessionCacheRegistry";
import {
  useEnvioDocumentoForm,
  type EnvioFormState,
} from "@/hooks/emails";
import { ContactosEnvio } from "./ContactosEnvio";
import { EmailChipsField } from "@/components/shared/emails/EmailChipsField";
import { useEnvioChips } from "@/components/shared/emails/useEnvioChips";

export interface EnviarDocumentoPayload {
  destinatarios: Array<{ email: string; nombre?: string; contacto_id?: string }>;
  cc: string[];
  asunto: string;
  mensaje: string;
  marcarEnviada: boolean;
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  clienteId: string | null;
  titulo: string;
  descripcion?: string;
  buildAsuntoInicial: () => string;
  mostrarMarcarEnviada?: boolean;
  labelMarcarEnviada?: React.ReactNode;
  labelBotonEnviar?: string;
  labelBotonReenviar?: string;
  esReenvio?: boolean;
  loading?: boolean;
  ccInicial?: string[] | null;
  destinatariosInicial?: string[] | null;
  soloContactosRegistrados?: boolean;
  onEnviar: (payload: EnviarDocumentoPayload, form: EnvioFormState) => Promise<void> | void;
}

export function EnviarDocumentoDialog(props: Props) {
  const generation = useSyncExternalStore(
    subscribeSessionCacheGeneration, getSessionCacheGeneration, getSessionCacheGeneration,
  );
  const scope = captureAuthDataScope();
  return <EnviarDocumentoForm key={JSON.stringify([props.clienteId, generation])} {...props} scope={scope} />;
}

function EnviarDocumentoForm({
  open, onOpenChange, clienteId, titulo, descripcion,
  buildAsuntoInicial, mostrarMarcarEnviada, labelMarcarEnviada,
  labelBotonEnviar = "Enviar", labelBotonReenviar = "Reenviar",
  esReenvio, loading, ccInicial, destinatariosInicial, soloContactosRegistrados, onEnviar, scope,
}: Props & { scope: ReturnType<typeof captureAuthDataScope> }) {
  const form = useEnvioDocumentoForm(open, clienteId, buildAsuntoInicial, {
    ccInicial,
    destinatariosManualesInicial: destinatariosInicial,
    copiaSoloContacto: soloContactosRegistrados,
    scope,
  });
  const permitidos = useMemo(() => (soloContactosRegistrados ? new Set(form.contactos.map(({ email }) => email.trim().toLowerCase())) : undefined), [soloContactosRegistrados, form.contactos]);
  const chips = useEnvioChips(form, permitidos);
  const contactosNoDisponibles = form.loadingContactos || form.errorContactos;
  const hayCorreosInvalidos = soloContactosRegistrados && [...chips.paraChips, ...chips.ccChips].some((chip) => chip.invalid);
  const puedeEnviar = form.destinatarios.length > 0 && !loading && !(soloContactosRegistrados && contactosNoDisponibles) && !hayCorreosInvalidos;

  const handleSubmit = async () => {
    if (!puedeEnviar || !scope.isCurrent()) return;
    await onEnviar({ destinatarios: form.destinatarios, cc: form.ccEmails, asunto: form.asunto, mensaje: form.mensaje, marcarEnviada: form.marcarEnviada }, form);
  };

  const isDirty = envioEsDirty(form, ccInicial);

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      icon={Send}
      title={titulo}
      description={descripcion ?? "Envía el documento al cliente por correo con la imagen de tu empresa."}
      size="xl"
      busy={!!loading}
      isDirty={isDirty}
      footer={
        <>
          <ConteoDestinatarios destinatarios={form.destinatarios.length} copias={form.ccEmails.length} />
          <FormDialogCancelarBoton onCancelar={() => onOpenChange(false)} disabled={loading} />
          <Button type="button" onClick={handleSubmit} disabled={!puedeEnviar} loading={loading}>
            {esReenvio ? labelBotonReenviar : labelBotonEnviar}
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        <Label htmlFor="envio-para">
          Para <span className="text-destructive">*</span>
        </Label>
        {soloContactosRegistrados && (
          <p className="text-body-sm text-muted-foreground">Elige correos registrados en el cliente para Para y CC.</p>
        )}
        <EmailChipsField
          id="envio-para"
          chips={chips.paraChips}
          onAdd={chips.handleParaAdd}
          onRemove={chips.handleParaRemove}
          ariaLabel="Destinatarios"
          placeholder="escribe un correo o marca un contacto abajo…"
        />
        <ContactosEnvio form={form} mostrarError={soloContactosRegistrados} />
      </div>

      <div className="space-y-2">
        <Label htmlFor="envio-cc">Copia (CC)</Label>
        <EmailChipsField
          id="envio-cc"
          chips={chips.ccChips}
          lockedChips={chipCopiaPropia(form.userEmail, soloContactosRegistrados)}
          onAdd={chips.handleCcAdd}
          onRemove={chips.handleCcRemove}
          ariaLabel="Copia CC"
          placeholder="agrega correos en copia…"
        />
        {hayCorreosInvalidos && !contactosNoDisponibles && (
          <p role="alert" className="text-body-sm text-destructive">
            Retira o corrige los correos señalados antes de enviar.
          </p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="envio-asunto">Asunto</Label>
        <Input id="envio-asunto" value={form.asunto} onChange={(e) => form.setAsunto(e.target.value)} />
      </div>

      <div className="space-y-2">
        <Label htmlFor="envio-mensaje">Mensaje (opcional)</Label>
        <Textarea
          id="envio-mensaje"
          rows={4}
          value={form.mensaje}
          onChange={(e) => form.setMensaje(e.target.value)}
          placeholder="Mensaje personalizado para el cliente…"
        />
      </div>

      {mostrarMarcarEnviada && (
        <div className="flex items-center gap-2">
          <Checkbox
            id="envio-marcar-enviada"
            checked={form.marcarEnviada}
            onCheckedChange={(v) => form.setMarcarEnviada(!!v)}
          />
          <Label htmlFor="envio-marcar-enviada" className="text-body font-normal cursor-pointer">
            {labelMarcarEnviada ?? <>Marcar el documento como <strong>Enviado</strong></>}
          </Label>
        </div>
      )}
    </FormDialogShell>
  );
}

function envioEsDirty(
  f: Pick<EnvioFormState, "mensaje" | "ccEmails" | "userEmail" | "emailManual" | "ccManual">,
  ccInicial?: string[] | null,
): boolean {
  const base = new Set((ccInicial ?? []).map((e) => e.trim().toLowerCase()));
  if (f.userEmail) base.add(f.userEmail.trim().toLowerCase());
  return Boolean(f.mensaje.trim() || f.emailManual.trim() || f.ccManual.trim() || f.ccEmails.some((e) => !base.has(e.trim().toLowerCase())));
}
function ConteoDestinatarios({ destinatarios, copias }: { destinatarios: number; copias: number }) {
  return (
    <div className="mr-auto text-body-sm text-muted-foreground">
      {destinatarios} destinatario{destinatarios === 1 ? "" : "s"}
      {copias > 0 && <> · {copias} en copia</>}
    </div>
  );
}
function chipCopiaPropia(email: string | null, soloContactosRegistrados?: boolean) {
  if (!email) return [];
  return [{
    email, label: `${email} (tú)`,
    tooltip: soloContactosRegistrados ? "Tu correo está registrado en el cliente" : "Siempre se agrega tu correo",
  }];
}
