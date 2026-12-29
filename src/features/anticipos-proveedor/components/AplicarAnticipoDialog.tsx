/** Dialog "Aplicar anticipo a factura" (QW6). FormDialogShell + RHF + Zod. */
import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { useForm, Controller, type FieldErrors } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { notifyError } from "@/lib/ui/appFeedback";
import { ArrowRightLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { Label } from "@/components/ui/label";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { MoneyInput } from "@/components/shared/MoneyInput";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { SelectorFacturaAbierta } from "@/features/anticipos-proveedor/components/SelectorFacturaAbierta";
import { useAplicarAnticipo } from "@/features/anticipos-proveedor/hooks/useAnticipoProveedorMutations";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { hoyMx } from "@/lib/date/mx";
import type { AnticipoProveedorRow } from "@/features/anticipos-proveedor/hooks/useAnticiposProveedor";
import { fechaMinimaDesdeAnticipo } from "../domain/fechaAplicacion";
import { buildSchema } from "../domain/aplicarAnticipoSchema";
import { calcularTopeAplicable, tasaAplicacion } from "../domain/topeAplicacionAnticipo";
import { useTcDofPorFecha } from "@/features/catalogos/hooks";

type FormInput = z.input<ReturnType<typeof buildSchema>>;
type FormValues = z.output<ReturnType<typeof buildSchema>>;

interface Props { open: boolean; onOpenChange: (o: boolean) => void; anticipo: AnticipoProveedorRow | null; }

const textoFechaMinima = (fecha?: string) => (fecha ? formatDate(fecha) : "—");
const avisoConversion = (sinTc: boolean, fecha: string, tope: number | null, moneda: string) => sinTc
  ? `No hay tipo de cambio oficial para el ${formatDate(fecha)}: captúralo antes de aplicar.`
  : `Con el tipo de cambio oficial del ${formatDate(fecha)} puedes aplicar hasta ${formatCurrency(tope ?? 0, moneda)}.`;

export function AplicarAnticipoDialog({ open, onOpenChange, anticipo }: Props) {
  const aplicar = useAplicarAnticipo();
  const saldoDisponible = anticipo?.disponible ?? 0;
  const monedaAnticipo = anticipo?.moneda ?? "MXN";
  const [fechaTope, setFechaTope] = useState(() => hoyMx());
  const [saldoFacturaTope, setSaldoFacturaTope] = useState(0);
  const [monedaFacturaTope, setMonedaFacturaTope] = useState("MXN");
  const [fechaFactura, setFechaFactura] = useState<string | null>(null);
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const fechaMinima = fechaMinimaDesdeAnticipo(anticipo, fechaFactura);
  // MNY P1.3: el tope se calcula con el DOF de la FECHA DE APLICACIÓN, igual
  // que la valuación del servidor. Sin paridad no se adivina un 1:1.
  const { data: fila } = useTcDofPorFecha(fechaTope, open);
  const tcDof = tasaAplicacion(fila);
  const tope = useMemo(
    () =>
      calcularTopeAplicable({
        disponible: saldoDisponible,
        monedaAnticipo,
        saldoFactura: saldoFacturaTope,
        monedaFactura: monedaFacturaTope,
        tc: tcDof,
      }),
    [saldoDisponible, monedaAnticipo, saldoFacturaTope, monedaFacturaTope, tcDof],
  );
  const schema = useMemo(
    () => buildSchema(saldoDisponible, monedaAnticipo, tope.tope, fechaMinima),
    [saldoDisponible, monedaAnticipo, tope.tope, fechaMinima],
  );

  const { control, handleSubmit, reset, watch, setValue, formState: { errors, isDirty } } = useForm<FormInput, unknown, FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { facturaId: "", saldoFactura: 0, monedaFactura: "MXN", monto: 0, fechaAplicacion: hoyMx() },
  });

  useEffect(() => {
    if (!open) return;
    setSaldoFacturaTope(0); setFechaFactura(null);
    setMonedaFacturaTope("MXN"); setFechaTope(hoyMx());
    reset({ facturaId: "", saldoFactura: 0, monedaFactura: "MXN", monto: 0, fechaAplicacion: hoyMx() });
  }, [open, reset]);

  const handleOpenChange = (o: boolean) => {
    if (!o && aplicar.isPending) return;
    if (!o) reset();
    onOpenChange(o);
  };

  const facturaId = watch("facturaId");
  const monedaFactura = watch("monedaFactura");
  const fechaAplicacion = watch("fechaAplicacion");
  useEffect(() => { if (fechaAplicacion) setFechaTope(fechaAplicacion); }, [fechaAplicacion]);
  const monedaDifiere = Boolean(anticipo) && monedaFactura && anticipo!.moneda !== monedaFactura;

  // B-061: handler de inválidos — el JSON crudo de zod ya no se traga.
  const onInvalid = (errs: FieldErrors<FormInput>) => {
    const first = Object.values(errs)[0];
    notifyError(undefined, {
      title: "Revisa el formulario",
      description: first?.message?.toString() ?? "Hay campos inválidos o incompletos.",
      method: "ANTICIPO_APLICAR_FORM_INVALID",
    });
  };

  const onSubmit = handleSubmit(async (values) => {
    if (!anticipo || aplicar.isPending) return;
    try {
      await aplicar.mutateAsync({
        anticipoId: anticipo.id, facturaId: values.facturaId,
        monto: values.monto, fechaAplicacion: values.fechaAplicacion,
      });
      reset();
      onOpenChange(false);
    } catch { /* El hook `useAplicarAnticipo` notifica el error real. */ }
  }, onInvalid);

  const footer = (
    <>
      <FormDialogCancelarBoton onCancelar={() => handleOpenChange(false)} disabled={aplicar.isPending} />
      <Button onClick={onSubmit} disabled={!facturaId || fechaInvalida} loading={aplicar.isPending}>{aplicar.isPending ? "Aplicando…" : "Aplicar anticipo"}</Button>
    </>
  );

  if (!anticipo) return null;

  return (
    <FormDialogShell
      open={open}
      onOpenChange={handleOpenChange}
      isDirty={isDirty}
      busy={aplicar.isPending}
      icon={ArrowRightLeft}
      title="Aplicar anticipo a factura"
      description={`Saldo disponible del anticipo: ${formatCurrency(saldoDisponible, anticipo.moneda)} (${anticipo.proveedor_nombre ?? "proveedor"}).`}
      size="lg"
      footer={footer}
    >
      <FormDialogSection title="Factura destino">
        <div className="space-y-1.5 md:col-span-2">
          <Label htmlFor="apl-factura">Factura abierta</Label>
          <Controller
            control={control}
            name="facturaId"
            render={({ field }) => (
              <SelectorFacturaAbierta
                id="apl-factura"
                proveedorId={anticipo.proveedor_id}
                value={field.value}
                onChange={(id, saldo, moneda, fechaEmision) => {
                  setFechaFactura(fechaEmision ?? null);
                  field.onChange(id);
                  setValue("saldoFactura", saldo);
                  setValue("monedaFactura", moneda);
                  setSaldoFacturaTope(saldo);
                  setMonedaFacturaTope(moneda);
                }}
              />
            )}
          />
          {errors.facturaId && <p className="text-label text-destructive">{errors.facturaId.message}</p>}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="apl-fecha">Fecha de aplicación</Label>
          <Controller
            control={control}
            name="fechaAplicacion"
            render={({ field }) => (
              <DatePickerMx
                id="apl-fecha"
                name="fechaAplicacion"
                value={field.value ?? ""}
                onChange={field.onChange}
                onInvalidChange={setFechaInvalida}
                calendarMin={fechaMinima}
                calendarMax={hoyMx()}
                className="w-full"
              />
            )}
          />
          <p className="text-label text-muted-foreground">Fecha mínima: {textoFechaMinima(fechaMinima)}.</p>
          {errors.fechaAplicacion && <p className="text-label text-destructive">{errors.fechaAplicacion.message}</p>}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="apl-monto">Monto a aplicar ({anticipo.moneda})</Label>
          <Controller control={control} name="monto" render={({ field }) => (
            <MoneyInput
              id="apl-monto" name="monto" currency={anticipo.moneda}
              value={Number(field.value) || 0} onChange={field.onChange} onBlur={field.onBlur}
              max={tope.tope ?? saldoDisponible} disabled={aplicar.isPending} aria-invalid={!!errors.monto}
            />
          )} />
          {errors.monto && <p className="text-label text-destructive">{errors.monto.message}</p>}
        </div>
        {monedaDifiere && (
          <p className="text-label text-muted-foreground md:col-span-2">
            Capturas el monto en {anticipo.moneda} y la factura está en {monedaFactura}.{" "}
            {avisoConversion(tope.sinTipoCambio, fechaTope, tope.tope, anticipo.moneda)}
          </p>
        )}
      </FormDialogSection>
    </FormDialogShell>
  );
}
