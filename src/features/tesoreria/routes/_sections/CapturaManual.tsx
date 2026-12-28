import { useState } from "react";
import { Button } from "@/components/ui/button";
import { usePayloadRequestId, scopeDePayload } from "@/lib/idempotency";
import { useRegistrarMovimientoManual } from "../../hooks";
import type { CuentaBancaria } from "../../services";
import { resto, type Linea } from "../../domain/evidencia";
import type { MovimientoManualInput } from "../../domain/movimientoManual";
import { MovimientoManualDialog } from "./MovimientoManualDialog";

export function CapturaManual({ cuentas, inicial, desdePdf = false, bloqueado, cerrar }: {
  cuentas: CuentaBancaria[];
  inicial: Partial<MovimientoManualInput>;
  desdePdf?: boolean;
  bloqueado?: boolean;
  cerrar: () => void;
}) {
  const [manualForm, setManualForm] = useState(inicial);
  const [editado, editar] = useState(false);
  const claveManual = usePayloadRequestId();
  const registrarManual = useRegistrarMovimientoManual();
  const setManualField = <K extends keyof MovimientoManualInput>(key: K, value: MovimientoManualInput[K]) => {
    editar(true);
    setManualForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleGuardarManual = () => {
    if (bloqueado || registrarManual.isPending) return;
    const { cuentaBancariaId, fecha, concepto, referencia, tipo, monto } = manualForm as MovimientoManualInput;
    registrarManual.mutate({
      cuentaBancariaId,
      fecha,
      concepto,
      referencia,
      cargo: tipo === "cargo" ? monto : 0,
      abono: tipo === "abono" ? monto : 0,
      claveIdempotencia: claveManual.get(scopeDePayload([cuentaBancariaId, fecha, concepto, tipo, monto])),
    }, {
      onSuccess: () => {
        claveManual.reset();
        cerrar();
      },
    });
  };

  return (
    <MovimientoManualDialog open onOpenChange={(open) => { if (!open) cerrar(); }}
      cuentas={cuentas} manualForm={manualForm} setManualField={setManualField}
      onGuardar={handleGuardarManual} isPending={registrarManual.isPending}
      desdePdf={desdePdf} editado={editado} bloqueado={bloqueado} />
  );
}

export function CapturaDesdeLinea({ cuenta, linea, bloqueado }: {
  cuenta: CuentaBancaria | undefined; linea: Linea; bloqueado: boolean;
}) {
  const [abierto, abrir] = useState(false);
  if (!cuenta) return null;
  return (
    <>
      <Button type="button" variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal md:h-auto"
        disabled={bloqueado} onClick={() => abrir(true)}>
        Crear un movimiento nuevo en el auxiliar
      </Button>
      {abierto && <CapturaManual desdePdf cuentas={[cuenta]} cerrar={() => abrir(false)} bloqueado={bloqueado}
        inicial={{ cuentaBancariaId: cuenta.id, fecha: linea.fecha, referencia: linea.referencia,
          concepto: linea.concepto, tipo: linea.importe < 0 ? "cargo" : "abono", monto: resto(linea) / 100 }} />}
    </>
  );
}
