/**
 * Diálogos de confirmación para cerrar/reabrir embarque.
 * Extraído de `TabCierre.tsx` (v13.139.12) para mantener archivos < 200 líneas.
 */
import { Lock, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { CIERRE_MOTIVO_MIN } from "@/features/embarques/hooks/useCierreDialog";
import type { VerificacionDocumentalPendiente } from "../../hooks/useDocsFaltantesParaEstado";
import { AvisoVerificacionDocumental } from "../tabDocumentos/AvisoVerificacionDocumental";

interface CerrarDialogProps {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  confirmText: string;
  onConfirmTextChange: (v: string) => void;
  puedeConfirmar: boolean;
  isPending: boolean;
  onConfirm: () => void;
  forzado?: boolean;
  sinVerificar?: VerificacionDocumentalPendiente;
}

export function CerrarEmbarqueDialog({
  open,
  onOpenChange,
  confirmText,
  onConfirmTextChange,
  puedeConfirmar,
  isPending,
  onConfirm,
  forzado = false,
  sinVerificar,
}: CerrarDialogProps) {
  const palabra = forzado ? "FORZAR CIERRE" : "CERRAR";
  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      busy={isPending}
      isDirty={confirmText.trim().length > 0}
      icon={Lock}
      title={forzado ? "Confirmar cierre forzado" : "Confirmar cierre del embarque"}
      description={
        <>
          El cierre bloqueará la edición del embarque. Un administrador autorizado podrá reabrirlo con un motivo que quedará registrado en bitácora.
          {forzado && " Hay validaciones pendientes. La bitácora registrará el cierre como forzado. "}
          Escribe <strong>{palabra}</strong> para confirmar.
        </>
      }
      size="md"
      footer={
        <>
          <FormDialogCancelarBoton onCancelar={() => onOpenChange(false)} disabled={isPending} />
          <Button
            variant={forzado ? "destructive" : "default"}
            disabled={!puedeConfirmar || isPending}
            loading={isPending}
            onClick={onConfirm}
          >
            {forzado ? "Forzar cierre" : "Cerrar embarque"}
          </Button>
        </>
      }
    >
      <AvisoVerificacionDocumental estado={sinVerificar} />
      <div className="space-y-2">
        <Label htmlFor="confirm-cerrar">Confirmación</Label>
        <Input
          id="confirm-cerrar"
          value={confirmText}
          onChange={(e) => onConfirmTextChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && puedeConfirmar && !isPending) {
              e.preventDefault();
              onConfirm();
            }
          }}
          placeholder={palabra}
          disabled={isPending}
        />
      </div>
    </FormDialogShell>
  );
}

interface ReabrirDialogProps {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  motivo: string;
  onMotivoChange: (v: string) => void;
  puedeConfirmar: boolean;
  isPending: boolean;
  onConfirm: () => void;
}

export function ReabrirEmbarqueDialog({
  open,
  onOpenChange,
  motivo,
  onMotivoChange,
  puedeConfirmar,
  isPending,
  onConfirm,
}: ReabrirDialogProps) {
  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      busy={isPending}
      isDirty={motivo.trim().length > 0}
      icon={RotateCcw}
      title="Reabrir embarque cerrado"
      description={`Describe el motivo (mínimo ${CIERRE_MOTIVO_MIN} caracteres). Quedará registrado en bitácora.`}
      size="md"
      footer={
        <>
          <FormDialogCancelarBoton onCancelar={() => onOpenChange(false)} disabled={isPending} />
          <Button disabled={!puedeConfirmar || isPending} loading={isPending} onClick={onConfirm}>
            Reabrir
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        <Label htmlFor="motivo-reapertura">Motivo</Label>
        <Textarea
          id="motivo-reapertura"
          value={motivo}
          onChange={(e) => onMotivoChange(e.target.value)}
          rows={4}
          disabled={isPending}
        />
        <p className="text-body-sm text-muted-foreground">
          {motivo.trim().length}/{CIERRE_MOTIVO_MIN} caracteres
        </p>
      </div>
    </FormDialogShell>
  );
}
