/**
 * DialogEnviarEstadoCuenta — envía el estado de cuenta del cliente por email.
 *
 * QW12 Tanda 3 — Quick Wins facturación.
 */
import { z } from "zod";
import { useMemo, useState } from "react";
import { Mail } from "lucide-react";
import { usePayloadRequestId } from "@/lib/idempotency";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { useContactosClienteParaEnvio } from "@/features/facturacion/hooks/useContactosClienteParaEnvio";
import { useEstadoCuentaEmail } from "@/features/cobranza/hooks/useEstadoCuentaEmail";
import { formatCurrency, formatPeriodoFechas } from "@/lib/formatters";
import type { FacturaEstadoCuenta } from "@/features/facturacion/types";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  clienteId: string;
  clienteNombre: string | null;
  periodo: string;
  desde: string | null;
  hasta: string | null;
  rows: ReadonlyArray<FacturaEstadoCuenta>;
}

function useDestinatario(clienteId: string, open: boolean, email: string) {
  const destinos = useContactosClienteParaEnvio(clienteId, open);
  const datos = destinos.data;
  const sugerido = datos?.emailCliente?.trim() || datos?.emailSugerido?.trim()
    || datos?.contactos?.find(c => c.email.trim())?.email.trim() || "";
  const correo = email.trim() || sugerido;
  const emailValido = !correo || z.string().email().safeParse(correo).success;
  const ayuda = correo ? `Se enviará a ${correo}.` : destinos.isLoading
    ? "Consultando el destinatario del cliente…"
    : "Escribe un correo vigente del cliente para enviar el estado de cuenta.";
  return { correo, emailValido, ayuda };
}

export function DialogEnviarEstadoCuenta({
  open, onOpenChange, clienteId, clienteNombre, periodo, desde, hasta, rows,
}: Props) {
  const [email, setEmail] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [enviandoA, setEnviandoA] = useState("");

  const solicitud = usePayloadRequestId();
  const cerrar = () => {
    setEmail("");
    setEnviandoA("");
    setMensaje("");
    solicitud.reset();
    onOpenChange(false);
  };

  const totales = useMemo(() => {
    const porMoneda = new Map<FacturaEstadoCuenta["moneda"], { total: number; saldo: number; vencido: number }>();
    for (const fila of rows) {
      if (fila.saldo === null || fila.total === null) continue;
      const importes = porMoneda.get(fila.moneda) ?? { total: 0, saldo: 0, vencido: 0 };
      importes.total += fila.total;
      importes.saldo += fila.saldo;
      if ((fila.dias_vencido ?? 0) > 0) importes.vencido += fila.saldo;
      porMoneda.set(fila.moneda, importes);
    }
    return [...porMoneda];
  }, [rows]);

  const { mutate, isPending } = useEstadoCuentaEmail({
    onSuccess: cerrar,
  });

  const { correo, emailValido, ayuda } = useDestinatario(clienteId, open, isPending ? enviandoA : email);
  const puedeEnviar = !isPending && !!correo && emailValido;

  const handleEnviar = () => {
    if (!puedeEnviar) return;
    setEnviandoA(correo);
    mutate({
      clienteId,
      requestId: solicitud.get(JSON.stringify([clienteId, desde, hasta, periodo, correo.toLowerCase(), mensaje.trim()])),
      periodo,
      contactoEmail: correo,
      mensaje: mensaje.trim() || undefined,
      fechaDesde: desde,
      fechaHasta: hasta,
    });
  };

  const footer = (
    <div className="flex justify-end gap-2">
      <FormDialogCancelarBoton onCancelar={cerrar} disabled={isPending} />
      <Button onClick={handleEnviar} disabled={!puedeEnviar} loading={isPending}>
          {isPending ? "Enviando…" : (
          "Enviar estado de cuenta"
        )}
      </Button>
    </div>
  );

  return (
    <FormDialogShell
      open={open}
      onOpenChange={(abierto) => { if (abierto) onOpenChange(true); else if (!isPending) cerrar(); }}
      busy={isPending}
      isDirty={email.trim().length > 0 || mensaje.trim().length > 0}
      icon={Mail}
      title="Enviar estado de cuenta por email"
      description={clienteNombre ?? "Cliente"}
      size="md"
      footer={footer}
    >
      <div className="space-y-4">
        <p className="text-body-sm">
          Periodo del correo: <strong>{formatPeriodoFechas(desde, hasta)}</strong>
        </p>
        <div className="space-y-2 text-body-sm">
          <p className="font-medium">Resumen de filas visibles</p>
          <p className="text-muted-foreground">El correo toma el periodo completo. Los importes de abajo resumen las filas visibles.</p>
          {totales.length === 0 && <p className="text-muted-foreground">Sin importes disponibles en las filas visibles.</p>}
          {totales.map(([moneda, importes]) => (
            <dl key={moneda} aria-label={`Importes en ${moneda}`} className="grid grid-cols-1 gap-2 border-t pt-3 sm:grid-cols-3">
              <div>
                <dt className="text-muted-foreground">Total</dt>
                <dd className="font-semibold tabular-nums">{formatCurrency(importes.total, moneda)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Saldo</dt>
                <dd className="font-semibold tabular-nums">{formatCurrency(importes.saldo, moneda)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Vencido</dt>
                <dd className="font-semibold tabular-nums text-destructive">{formatCurrency(importes.vencido, moneda)}</dd>
              </div>
            </dl>
          ))}
        </div>

        <div className="space-y-2">
          <Label htmlFor="email-estado-cuenta">Correo del destinatario (opcional)</Label>
          <Input
            id="email-estado-cuenta"
            type="email"
            spellCheck={false}
            placeholder="contacto@cliente.com"
            value={isPending ? enviandoA : email}
            disabled={isPending}
            aria-invalid={!emailValido || undefined}
            aria-describedby={emailValido ? "email-estado-cuenta-ayuda" : "email-estado-cuenta-error"}
            onChange={(e) => setEmail(e.target.value)}
          />
          {emailValido ? (
            <p id="email-estado-cuenta-ayuda" className="text-label text-muted-foreground">
              {ayuda}
            </p>
          ) : (
            <p id="email-estado-cuenta-error" role="alert" className="text-label text-destructive">
              Ingresa un correo válido, por ejemplo contacto@cliente.com.
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="mensaje-estado-cuenta">Mensaje opcional</Label>
          <Textarea
            id="mensaje-estado-cuenta"
            disabled={isPending}
            placeholder="Ej. Te comparto tu estado de cuenta al cierre del periodo. Quedo atento a cualquier duda."
            value={mensaje}
            onChange={(e) => setMensaje(e.target.value)}
            rows={3}
            maxLength={2000}
          />
        </div>
      </div>
    </FormDialogShell>
  );
}
