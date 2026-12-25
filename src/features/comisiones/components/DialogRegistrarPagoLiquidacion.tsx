import { useEffect, useRef, useState } from "react";
import { BadgeDollarSign } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { formatCurrency } from "@/lib/formatters";
import { useRegistrarPagoLiquidacion } from "@/features/comisiones/hooks";
import type { LiquidacionRow } from "@/features/comisiones/services";
import { hoyMx } from "@/lib/date/mx";


export function DialogRegistrarPagoLiquidacion({
  open, onOpenChange, liq, vendedoraNombre,
}: { open: boolean; onOpenChange: (o: boolean) => void; liq: LiquidacionRow | null; vendedoraNombre?: string | null }) {
  const [fecha, setFecha] = useState(() => hoyMx());
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const [metodo, setMetodo] = useState("Transferencia");
  const [referencia, setReferencia] = useState("");
  const reg = useRegistrarPagoLiquidacion();
  const liqId = liq?.id;
  const prevLiqIdRef = useRef(liqId);

  useEffect(() => {
    if (!open || prevLiqIdRef.current !== liqId) {
      prevLiqIdRef.current = liqId;
      setFecha(hoyMx());
      setFechaInvalida(false);
      setMetodo("Transferencia");
      setReferencia("");
    }
  }, [open, liqId]);

  if (!liq) return null;

  // 13.85.10 — Toasts viven en `useRegistrarPagoLiquidacion`. Aquí sólo cerramos el dialog.
  const submit = () => {
    if (reg.isPending || !fecha || fechaInvalida) return;
    reg.mutate(
      { id: liq.id, fecha_pago: fecha, metodo_pago: metodo, referencia },
      { onSuccess: () => onOpenChange(false) },
    );
  };

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      isDirty={referencia.trim().length > 0}
      busy={reg.isPending}
      icon={BadgeDollarSign}
      title={`Registrar pago de liquidación · ${liq.periodo}`}
      description={`Vendedora: ${vendedoraNombre || "Sin identificar"}`}
      size="lg"
      headerAside={
        <div className="text-right">
          <div className="text-overline">Total a pagar</div>
          <div className="text-body-sm font-semibold tabular-nums">{formatCurrency(Number(liq.total_mxn), "MXN")}</div>
        </div>
      }
      footer={
        <>
          <FormDialogCancelarBoton onCancelar={() => onOpenChange(false)} disabled={reg.isPending} />
          <Button onClick={submit} disabled={!fecha || fechaInvalida} loading={reg.isPending}>
            Registrar
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor="pago-liq-fecha">Fecha</Label>
          <DatePickerMx
            id="pago-liq-fecha"
            value={fecha}
            onChange={setFecha}
            max={hoyMx()}
            avisarInhabil
            onInvalidChange={setFechaInvalida}
            className="w-full"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="pago-liq-metodo">Medio de pago</Label>
          <Select value={metodo} onValueChange={setMetodo}>
            <SelectTrigger id="pago-liq-metodo"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="Transferencia">Transferencia</SelectItem>
              <SelectItem value="Cheque">Cheque</SelectItem>
              <SelectItem value="Efectivo">Efectivo</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="pago-liq-referencia">Referencia</Label>
        <Input id="pago-liq-referencia" value={referencia} onChange={(e) => setReferencia(e.target.value)} placeholder="No. operación o cheque" />
        {metodo !== "Efectivo" && (
          <p className="text-body-sm text-muted-foreground">Para vincular el cargo en LibrePaq usa la referencia exacta del estado de cuenta.</p>
        )}
      </div>
    </FormDialogShell>
  );
}
