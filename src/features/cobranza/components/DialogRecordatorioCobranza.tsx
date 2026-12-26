/**
 * DialogRecordatorioCobranza — envía un recordatorio de pago manual por email.
 *
 * v13.313.1
 */
import { Mail } from "lucide-react";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { useDialogRecordatorioController } from "@/features/cobranza/hooks/useDialogRecordatorioController";
import { DestinatarioRecordatorioAviso } from "./DestinatarioRecordatorioAviso";
import { formatCurrency } from "@/lib/formatters";

export interface FacturaRecordatorio {
  factura_id: string;
  numero: string | null;
  total: number;
  saldo: number;
  moneda: string;
  dias_vencido: number;
  fecha_vencimiento?: string | null;
  cliente_nombre?: string | null;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  factura: FacturaRecordatorio | null;
}

function etiquetaVencimiento(dias: number) {
  if (dias === 0) return "Vence hoy";
  const cantidad = Math.abs(dias);
  const periodo = `${cantidad} ${cantidad === 1 ? "día" : "días"}`;
  return dias > 0 ? `Vencida hace ${periodo}` : `Vence en ${periodo}`;
}

export function DialogRecordatorioCobranza({ open, onOpenChange, factura }: Props) {
  const { nota, setNota, email, consultando, puedeEnviar, requiereRevision, errorMessage,
    isPending, isError, handleEnviar, revisarDestinatario }
    = useDialogRecordatorioController(factura?.factura_id, open, onOpenChange);

  if (!factura) return null;

  const saldo = factura.saldo ?? factura.total ?? 0;

  const footer = (
    <div className="flex justify-end gap-2">
      <FormDialogCancelarBoton onCancelar={() => onOpenChange(false)} disabled={isPending} />
      <Button onClick={handleEnviar} disabled={!puedeEnviar || isPending} loading={isPending}>
          {isPending ? "Enviando…" : (
          "Enviar recordatorio"
        )}
      </Button>
    </div>
  );

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      isDirty={nota.trim().length > 0}
      icon={Mail}
      title={`Recordatorio de pago — ${factura.numero}`}
      description={`${factura.cliente_nombre ?? "Cliente"} · Saldo ${formatCurrency(saldo, factura.moneda)} · ${etiquetaVencimiento(factura.dias_vencido)}`}
      size="md"
      busy={isPending}
      footer={footer}
    >
      <div className="space-y-4">
        <DestinatarioRecordatorioAviso
          email={email}
          isLoading={consultando}
          isError={isError}
          errorMessage={errorMessage}
          requiereRevision={requiereRevision}
          onRetry={() => { void revisarDestinatario(); }}
          disabled={isPending}
        />
        <div className="space-y-2">
          <Label htmlFor="nota-recordatorio">Mensaje opcional</Label>
          <Textarea
            id="nota-recordatorio"
            placeholder="Ej. Quedamos atentos a tu pago. Cualquier aclaración, con gusto te apoyamos."
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            rows={4}
            maxLength={2000}
            disabled={isPending}
          />
        </div>
      </div>
    </FormDialogShell>
  );
}
