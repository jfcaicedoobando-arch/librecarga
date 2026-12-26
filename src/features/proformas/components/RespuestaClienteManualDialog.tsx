/**
 * Dialog fallback para que el equipo contable/operativo marque la proforma
 * como Aceptada o Rechazada manualmente (cuando el cliente confirmó por otro
 * canal: llamada, WhatsApp, email fuera de sistema).
 *
 * Migrado a FormDialogShell (v13.152.0 — Oleada 3).
 */
import { useRef, useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import type { RespuestaCliente } from "@/features/proformas/services/respuestaCliente";
import { useResponderProformaManual } from "@/features/proformas/hooks/useResponderProformaManual";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  proformaId: string;
  numero: string;
  modo: Exclude<RespuestaCliente, "pendiente">;
}

export function RespuestaClienteManualDialog({
  open,
  onOpenChange,
  proformaId,
  numero,
  modo,
}: Props) {
  const [motivo, setMotivo] = useState("");
  const [intentoRechazar, setIntentoRechazar] = useState(false);
  const motivoRef = useRef<HTMLTextAreaElement>(null);
  const responder = useResponderProformaManual();

  const esAceptar = modo === "aceptada";
  const loading = responder.isPending;
  const motivoInvalido = !esAceptar && intentoRechazar && !motivo.trim();

  function handleConfirmar() {
    if (!esAceptar && !motivo.trim()) {
      setIntentoRechazar(true);
      motivoRef.current?.focus();
      return;
    }
    responder.mutate(
      { proformaId, numero, modo, motivo },
      {
        onSuccess: () => {
          onOpenChange(false);
          setMotivo("");
        },
      },
    );
  }

  const footer = (
    <>
      <FormDialogCancelarBoton onCancelar={() => onOpenChange(false)} disabled={loading} />
      <Button
        variant={esAceptar ? "default" : "destructive"}
        onClick={handleConfirmar} loading={loading}>
        {esAceptar ? "Confirmar aceptación" : "Confirmar rechazo"}
      </Button>
    </>
  );

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      icon={esAceptar ? CheckCircle2 : XCircle}
      title={esAceptar ? "Marcar aceptada por el cliente" : "Marcar rechazada por el cliente"}
      description={
        <>
          Usa esta opción cuando el cliente {esAceptar ? "aceptó" : "rechazó"} la proforma{" "}
          <span className="font-mono">{numero}</span> por otro canal (llamada, WhatsApp, email).
          Quedará registrada en bitácora con tu usuario.
        </>
      }
      size="md"
      footer={footer}
      isDirty={motivo.trim().length > 0}
      busy={loading}
    >
      <div className="space-y-2">
        <Label htmlFor="motivo-manual">
          {esAceptar ? "Nota / referencia (opcional)" : "Motivo de rechazo *"}
        </Label>
        <Textarea
          id="motivo-manual"
          ref={motivoRef}
          required={!esAceptar}
          aria-invalid={motivoInvalido || undefined}
          aria-describedby={motivoInvalido ? "motivo-manual-error" : undefined}
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          placeholder={
            esAceptar
              ? "Ej: Confirmado por WhatsApp con Juan Pérez el 02/07/2026."
              : "Ej: Cliente solicita revisar el flete y devolución de contenedor."
          }
          rows={3}
        />
        {motivoInvalido && (
          <p id="motivo-manual-error" className="text-body-sm text-destructive" role="alert">Indica el motivo de rechazo.</p>
        )}
      </div>
    </FormDialogShell>
  );
}
