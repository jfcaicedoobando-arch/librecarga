/**
 * N13 · "Registrar devolución" de un anticipo de proveedor.
 *
 * Cancelar es romper el cheque antes de entregarlo; devolver es que el
 * proveedor te deposite de vuelta lo que le sobró: el pago sí ocurrió, así que
 * conservamos el movimiento original y damos entrada al reembolso.
 *
 * El estado y las validaciones viven en `useDevolverAnticipoForm.ts`.
 */
import { useState } from "react";
import { Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { MoneyInput } from "@/components/shared/MoneyInput";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { useDevolverAnticipoForm } from "@/features/anticipos-proveedor/hooks/useDevolverAnticipoForm";
import { etiquetaCuenta } from "@/features/anticipos-proveedor/domain/etiquetaCuenta";
import { formatCurrency } from "@/lib/formatters";
import { hoyMx } from "@/lib/date/mx";
import type { AnticipoProveedorRow } from "@/features/anticipos-proveedor/hooks/useAnticiposProveedor";

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  anticipo: AnticipoProveedorRow | null;
}

export function DevolverAnticipoDialog({ open, onOpenChange, anticipo }: Props) {
  const f = useDevolverAnticipoForm({ open, anticipo, onOpenChange });
  const [fechaInvalida, setFechaInvalida] = useState(false);

  const cerrar = () => {
    setFechaInvalida(false);
    onOpenChange(false);
  };

  if (!anticipo) return null;

  return (
    <FormDialogShell
      open={open}
      onOpenChange={(o) => {
        if (o || !f.isPending) {
          if (!o) setFechaInvalida(false);
          onOpenChange(o);
        }
      }}
      isDirty={f.isDirty}
      busy={f.isPending}
      icon={Undo2}
      title="Registrar devolución del anticipo"
      description={
        <>
          {anticipo.proveedor_nombre ?? "El proveedor"} regresó el dinero. El anticipo quedará como{" "}
          <strong>devuelto</strong> con saldo cero. La devolución queda en el libro de pagos;
          sólo la bancaria genera un depósito por conciliar. Las aplicaciones y el pago original se conservan.
        </>
      }
      size="md"
      footer={
        <>
          <FormDialogCancelarBoton onCancelar={cerrar} disabled={f.isPending}>Volver</FormDialogCancelarBoton>
          <Button
            onClick={() => { if (!fechaInvalida) void f.handleConfirm(); }}
            disabled={f.isPending || !f.medioValido || !f.fecha || fechaInvalida}
            loading={f.isPending}
          >
            {f.isPending ? "Registrando…" : "Registrar devolución"}
          </Button>
        </>
      }
    >
      <fieldset disabled={f.isPending} className="min-w-0 space-y-4">
        <FormDialogSection title="Devolución recibida">
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="dev-medio">Medio de devolución</Label>
            <Select value={f.medio} onValueChange={(v) => f.setMedio(v === "Efectivo" ? "Efectivo" : "Bancario")}>
              <SelectTrigger id="dev-medio"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="Efectivo">Efectivo</SelectItem>
                <SelectItem value="Bancario">Depósito bancario</SelectItem>
              </SelectContent>
            </Select>
            {f.medio === "Efectivo" && (
              <p className="text-label text-muted-foreground">Registra el efectivo recibido sin generar movimientos bancarios.</p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="dev-monto">Monto devuelto</Label>
            <MoneyInput
              id="dev-monto"
              value={f.monto}
              onChange={f.setMonto}
              currency={f.moneda}
              max={f.disponible}
              disabled
              aria-invalid={f.excede}
            />
            <p className="text-label text-muted-foreground">
              La devolución es por el saldo completo: <span className="tabular-nums">{formatCurrency(f.disponible, f.moneda)}</span>.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="dev-fecha">Fecha de la devolución</Label>
            <DatePickerMx
              id="dev-fecha"
              value={f.fecha}
              onChange={f.setFecha}
              min={anticipo.fecha_anticipo ?? undefined}
              max={hoyMx()}
              avisarInhabil
              disabled={f.isPending}
              onInvalidChange={setFechaInvalida}
              aria-label="Fecha de la devolución"
              className="w-full"
            />
          </div>
          {f.medio === "Bancario" && (
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="dev-cuenta">Cuenta bancaria donde entró el dinero</Label>
              <Select value={f.cuentaId} onValueChange={f.setCuentaId}>
                <SelectTrigger id="dev-cuenta">
                  <SelectValue placeholder={`Selecciona una cuenta en ${f.moneda}`} />
                </SelectTrigger>
                <SelectContent>
                  {f.cuentasDeMoneda.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {etiquetaCuenta(c)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-label text-muted-foreground">
                {f.otraCuenta ? "Elegiste una cuenta distinta de la salida original. Confirma que aquí se recibió la devolución."
                  : f.cuentaOriginal ? "Se propone la cuenta de la salida original. Puedes elegir otra si ahí entró el depósito."
                    : "La cuenta original no está disponible en esta moneda. Elige explícitamente dónde entró la devolución."}
              </p>
              {f.cuentasDeMoneda.length === 0 && (
                <p className="text-label text-destructive">
                  No hay cuentas bancarias activas en {f.moneda}. Regístrala en Tesorería antes de continuar.
                </p>
              )}
            </div>
          )}
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="dev-referencia">Referencia (opcional)</Label>
            <Input
              id="dev-referencia"
              value={f.referencia}
              onChange={(e) => f.setReferencia(e.target.value)}
              placeholder="Ej. SPEI 4821990"
            />
          </div>
        </FormDialogSection>

        <FormDialogSection title="Motivo" cols={1}>
          <div className="space-y-1.5">
            <Label htmlFor="dev-motivo">¿Por qué nos devolvieron el anticipo?</Label>
            <Textarea
              id="dev-motivo"
              rows={3}
              value={f.motivo}
              onChange={(e) => f.setMotivo(e.target.value)}
              placeholder="Ej. El servicio no se realizó; el proveedor reembolsó el remanente."
            />
          </div>
        </FormDialogSection>
      </fieldset>
    </FormDialogShell>
  );
}
