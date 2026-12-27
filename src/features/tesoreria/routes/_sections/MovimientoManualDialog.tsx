/**
 * Diálogo de captura de movimiento manual (conciliación bancaria).
 * Extraído de `TesoreriaConciliacion` para bajar su complejidad y tamaño.
 */
import { useState } from "react";
import { etiquetaCuenta } from "@/features/anticipos-proveedor/domain/etiquetaCuenta";
import { Landmark } from "lucide-react";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogFooter } from "@/components/shared/FormDialogFooter";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/shared/MoneyInput";
import { Label } from "@/components/ui/label";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import {
  validarMovimientoManual,
  movimientoManualSucio,
  type MovimientoManualInput,
} from "@/features/tesoreria/domain/movimientoManual";

import { formatoImporteRevision } from "../../domain/import/importesRevision";
import { hoyMx } from "@/lib/date/mx";
import type { CuentaBancaria } from "@/features/tesoreria/services";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cuentas: CuentaBancaria[];
  manualForm: Partial<MovimientoManualInput>;
  setManualField: <K extends keyof MovimientoManualInput>(key: K, value: MovimientoManualInput[K]) => void;
  onGuardar: () => void;
  isPending: boolean;
  desdePdf?: boolean;
  editado?: boolean;
  bloqueado?: boolean;
}

const FORM_ID = "form-movimiento-manual";

/** MNY P2.5: mensaje inline de un campo requerido (también si está vacío). */
function ErrorCampo({ id, mensaje }: { id: string; mensaje?: string }) {
  if (!mensaje) return null;
  return (
    <p id={id} className="mt-1 text-body-sm text-destructive">
      {mensaje}
    </p>
  );
}

function visibles(errores: ReturnType<typeof validarMovimientoManual>, tocados: Record<string, boolean>, manualForm: Props["manualForm"]) {
  return {
    cuentaBancariaId: tocados.cuenta ? errores.cuentaBancariaId : undefined,
    fecha: tocados.fecha || manualForm.fecha ? errores.fecha : undefined,
    concepto: tocados.concepto ? errores.concepto : undefined,
    monto: tocados.monto ? errores.monto : undefined,
  };
}

function opcionesDialogo({ desdePdf, manualForm, editado }: Props, moneda: string | undefined) {
  if (desdePdf) return {
    titulo: "Crear apunte desde el PDF",
    descripcion: "Revisa los datos. Después de guardar, confirma el vínculo con el PDF.",
    texto: `Guardar ${manualForm.tipo} de ${formatoImporteRevision(manualForm.monto ?? 0, moneda ?? "")}`,
    sucio: !!editado,
  };
  return { titulo: "Registrar movimiento manual", descripcion: "Registra una comisión, un depósito o un ajuste en el auxiliar.",
    texto: "Guardar", sucio: movimientoManualSucio(manualForm) };
}

const puedeGuardar = (errores: ReturnType<typeof validarMovimientoManual>, fechaInvalida: boolean, bloqueado?: boolean) =>
  !bloqueado && !fechaInvalida && Object.keys(errores).length === 0;

export function MovimientoManualDialog(props: Props) {
  const { open, onOpenChange, cuentas, manualForm, setManualField, onGuardar, isPending, desdePdf, bloqueado } = props;
  // N3 (v13.823.386): la fecha no puede ser futura (día de negocio México) ni
  // anterior al corte de saldo inicial de la cuenta.
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const cuentaSel = cuentas.find((c) => c.id === manualForm.cuentaBancariaId);
  const hoyNegocio = hoyMx();
  const fechaCorte = cuentaSel?.fecha_saldo_inicial ?? null;
  const [tocados, tocar] = useState<Record<string, boolean>>({});
  const validar = (campo: string) => tocar(prev => ({ ...prev, [campo]: true }));
  const errores = validarMovimientoManual(manualForm, { hoyNegocio, fechaCorte });
  const manualEsValido = puedeGuardar(errores, fechaInvalida, bloqueado);
  const erroresManual = visibles(errores, tocados, manualForm);
  const monedaCuenta = cuentaSel?.moneda;
  const texto = opcionesDialogo(props, monedaCuenta);

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!manualEsValido || isPending) return;
    onGuardar();
  };

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      isDirty={texto.sucio}
      busy={isPending}

      icon={Landmark}
      title={texto.titulo}
      description={texto.descripcion}
      formId={FORM_ID}
      onSubmit={handleSubmit}
      bodyClassName="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:space-y-0"
      footer={
        <FormDialogFooter
          formId={FORM_ID}
          onCancel={() => onOpenChange(false)}
          confirmLabel={texto.texto}
          loading={isPending}
          disabled={!manualEsValido || isPending}
        />
      }
    >
      <div className="sm:col-span-2">
        <Label htmlFor="mov-cuenta">Cuenta bancaria *</Label>
        <Select
          disabled={desdePdf}
          value={manualForm.cuentaBancariaId ?? ""}
          onValueChange={(v) => setManualField("cuentaBancariaId", v)}
        >
          <SelectTrigger
            id="mov-cuenta" onBlur={() => validar("cuenta")}
            aria-invalid={!!erroresManual.cuentaBancariaId}
            aria-describedby={erroresManual.cuentaBancariaId ? "mov-cuenta-error" : undefined}
          >
            <SelectValue placeholder="Selecciona cuenta…" />
          </SelectTrigger>
          <SelectContent>
            {cuentas.map((c) => (
              <SelectItem key={c.id} value={c.id}>{etiquetaCuenta(c)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <ErrorCampo id="mov-cuenta-error" mensaje={erroresManual.cuentaBancariaId} />
      </div>
      <div onBlur={() => validar("fecha")}>
        <Label htmlFor="mov-fecha">Fecha *</Label>
        <DatePickerMx
          id="mov-fecha"
          value={manualForm.fecha ?? ""}
          onChange={(v) => setManualField("fecha", v)}
          onInvalidChange={setFechaInvalida}
          className="w-full"
          calendarMin={fechaCorte ?? undefined}
          calendarMax={hoyNegocio}
          errorText={erroresManual.fecha}
        />
      </div>

      <div>
        <Label htmlFor="mov-tipo">Tipo *</Label>
        <Select
          disabled={desdePdf}
          value={manualForm.tipo ?? "cargo"}
          onValueChange={(v) => setManualField("tipo", v as "cargo" | "abono")}
        >
          <SelectTrigger id="mov-tipo"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="cargo">Cargo</SelectItem>
            <SelectItem value="abono">Abono</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="sm:col-span-2">
        <Label htmlFor="mov-concepto">Concepto *</Label>
        <Input
          id="mov-concepto" onBlur={() => validar("concepto")}
          value={manualForm.concepto ?? ""}
          onChange={(e) => setManualField("concepto", e.target.value)}
          aria-invalid={!!erroresManual.concepto}
          aria-describedby={erroresManual.concepto ? "mov-concepto-error" : undefined}
        />
        <ErrorCampo id="mov-concepto-error" mensaje={erroresManual.concepto} />
      </div>
      <div>
        <Label htmlFor="mov-referencia">Referencia</Label>
        <Input
          id="mov-referencia"
          value={manualForm.referencia ?? ""}
          onChange={(e) => setManualField("referencia", e.target.value)}
        />
      </div>
      <div onBlur={() => validar("monto")}>
        <Label htmlFor="mov-importe">Importe *</Label>
        <MoneyInput
          id="mov-importe"
          value={manualForm.monto ?? null}
          onChange={(n: number) => setManualField("monto", n)}
          currency={monedaCuenta}
          aria-invalid={!!erroresManual.monto}
          aria-describedby={erroresManual.monto ? "mov-importe-error" : undefined}
        />
        <ErrorCampo id="mov-importe-error" mensaje={erroresManual.monto} />
    </div>
    </FormDialogShell>

  );
}
