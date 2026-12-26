import { useEffect, useRef, useState } from "react";
import { Warehouse } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { NumericInput, NullableNumericInput } from "@/components/shared/NumericInput";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { TarifaRecargosEditor } from "@/features/costeo";
import type { TarifaRecargoInput } from "@/features/costeo/services/tarifas";
import { useTarifaAlmacenaje } from "../hooks/useTarifaAlmacenaje";
import { PERIODICIDADES_ALMACENAJE, UNIDADES_ALMACENAJE } from "../domain/calculo";
import { faltantesTarifaAlmacenaje, type TarifaAlmacenajeInput } from "../services/tarifas";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  solicitudId: string;
  onSaved: () => void;
}

function crearEstadoInicial(solicitudId: string): TarifaAlmacenajeInput {
  return {
    solicitud_pricing_id: solicitudId, proveedor_id: "", moneda: "MXN", flete_base: 0, minimo: null,
    unidad: "Tarima", periodicidad: "Diaria", vigente_desde: "", vigente_hasta: "", notas: "",
  };
}

function esTarifaAlmacenajeDirty(
  f: TarifaAlmacenajeInput,
  inicial: TarifaAlmacenajeInput,
  recargosCount: number,
): boolean {
  return Boolean(
    f.proveedor_id || f.flete_base !== inicial.flete_base || f.minimo !== null
    || f.vigente_desde || f.vigente_hasta || f.notas || recargosCount > 0
    || f.moneda !== inicial.moneda || f.unidad !== inicial.unidad || f.periodicidad !== inicial.periodicidad,
  );
}

export function NuevaTarifaAlmacenajeDialog({ open, onOpenChange, solicitudId, onSaved }: Props) {
  const [f, setF] = useState<TarifaAlmacenajeInput>(() => crearEstadoInicial(solicitudId));
  const [recargos, setRecargos] = useState<TarifaRecargoInput[]>([]);
  const [desdeInvalida, setDesdeInvalida] = useState(false);
  const [hastaInvalida, setHastaInvalida] = useState(false);
  const fechasInvalidas = desdeInvalida || hastaInvalida;
  const prevOpenRef = useRef(open);
  const prevSolicitudRef = useRef(solicitudId);
  useEffect(() => {
    const abrio = open && !prevOpenRef.current;
    const cambioSolicitud = solicitudId !== prevSolicitudRef.current;
    prevOpenRef.current = open;
    prevSolicitudRef.current = solicitudId;
    if (abrio || (open && cambioSolicitud)) {
      setF(crearEstadoInicial(solicitudId));
      setRecargos([]);
      setDesdeInvalida(false);
      setHastaInvalida(false);
    }
  }, [open, solicitudId]);
  const set = (patch: Partial<TarifaAlmacenajeInput>) => setF((actual) => ({ ...actual, ...patch }));
  const faltantes = faltantesTarifaAlmacenaje(f);
  const inicial = crearEstadoInicial(solicitudId);
  const isDirty = esTarifaAlmacenajeDirty(f, inicial, recargos.length);
  const { almacenes, guardar } = useTarifaAlmacenaje(open, () => {
    onSaved();
    onOpenChange(false);
  });

  return (
    <FormDialogShell open={open} onOpenChange={onOpenChange} icon={Warehouse} size="lg"
      title="Nueva tarifa de almacenaje" description="Registra el costo del almacén proveedor y sus cargos adicionales."
      formId="tarifa-almacenaje" isDirty={isDirty} busy={guardar.isPending}
      onSubmit={(e) => { e.preventDefault(); if (faltantes.length === 0 && !fechasInvalidas && !guardar.isPending) guardar.mutate({ tarifa: { ...f, solicitud_pricing_id: solicitudId }, recargos }); }}
      footer={<>
        <FormDialogCancelarBoton onCancelar={() => onOpenChange(false)} disabled={guardar.isPending} />
        <Button type="submit" form="tarifa-almacenaje" loading={guardar.isPending} disabled={guardar.isPending || faltantes.length > 0 || fechasInvalidas}>Guardar</Button>
      </>}>
      <FormDialogSection title="Almacén y tarifa">
        <div><Label htmlFor="alm-proveedor">Almacén proveedor *</Label>
          <Select value={f.proveedor_id} onValueChange={(proveedor_id) => set({ proveedor_id })} disabled={guardar.isPending}>
            <SelectTrigger id="alm-proveedor"><SelectValue placeholder="Selecciona" /></SelectTrigger>
            <SelectContent>{(almacenes.data ?? []).map((a) => <SelectItem key={a.id} value={a.id}>{a.nombre}</SelectItem>)}</SelectContent>
          </Select>
          {!almacenes.isLoading && !almacenes.isError && almacenes.data?.length === 0 && <EmptyStateInline message="No hay proveedores tipo Almacenes." />}
          {almacenes.isError && <p role="alert" className="text-body-sm text-destructive">No se pudieron cargar los almacenes.</p>}
        </div>
        <div><Label htmlFor="alm-unidad">Unidad de cobro *</Label>
          <Select value={f.unidad} onValueChange={(unidad) => set({ unidad: unidad as TarifaAlmacenajeInput["unidad"] })} disabled={guardar.isPending}>
            <SelectTrigger id="alm-unidad"><SelectValue /></SelectTrigger>
            <SelectContent>{UNIDADES_ALMACENAJE.map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}</SelectContent>
          </Select></div>
        <div><Label htmlFor="alm-periodicidad">Periodicidad *</Label>
          <Select value={f.periodicidad} onValueChange={(periodicidad) => set({ periodicidad: periodicidad as TarifaAlmacenajeInput["periodicidad"] })} disabled={guardar.isPending}>
            <SelectTrigger id="alm-periodicidad"><SelectValue /></SelectTrigger>
            <SelectContent>{PERIODICIDADES_ALMACENAJE.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}</SelectContent>
          </Select></div>
        <div><Label htmlFor="alm-moneda">Moneda *</Label>
          <Select value={f.moneda} onValueChange={(moneda) => set({ moneda: moneda as "USD" | "MXN" })} disabled={guardar.isPending}>
            <SelectTrigger id="alm-moneda"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="MXN">MXN</SelectItem><SelectItem value="USD">USD</SelectItem></SelectContent>
          </Select></div>
        <div><Label htmlFor="alm-tarifa">Tarifa por unidad y periodo *</Label>
          <NumericInput id="alm-tarifa" decimals maxDecimals={2} value={f.flete_base} disabled={guardar.isPending} onChange={(flete_base) => set({ flete_base })} className="h-10" /></div>
        <div><Label htmlFor="alm-minimo">Mínimo de cobro</Label>
          <NullableNumericInput id="alm-minimo" decimals maxDecimals={2} value={f.minimo} disabled={guardar.isPending} onChange={(minimo) => set({ minimo })} className="h-10" /></div>
      </FormDialogSection>
      <FormDialogSection title="Vigencia y notas">
        <div><Label htmlFor="alm-desde">Vigente desde *</Label><DatePickerMx id="alm-desde" aria-label="Vigente desde"
          value={f.vigente_desde} max={f.vigente_hasta || undefined} disabled={guardar.isPending} onInvalidChange={setDesdeInvalida} onChange={(v) => set({ vigente_desde: v ?? "" })} /></div>
        <div><Label htmlFor="alm-hasta">Vigente hasta *</Label><DatePickerMx id="alm-hasta" aria-label="Vigente hasta"
          value={f.vigente_hasta} min={f.vigente_desde || undefined} disabled={guardar.isPending} onInvalidChange={setHastaInvalida} onChange={(v) => set({ vigente_hasta: v ?? "" })} /></div>
        <div className="col-span-full"><Label htmlFor="alm-notas">Notas</Label>
          <Input id="alm-notas" value={f.notas} maxLength={500} disabled={guardar.isPending} onChange={(e) => set({ notas: e.target.value })} /></div>
      </FormDialogSection>
      <FormDialogSection title="Maniobras y otros cargos" cols={1}>
        <TarifaRecargosEditor value={recargos} onChange={setRecargos} modo="Terrestre" moneda={f.moneda} />
      </FormDialogSection>
      {faltantes.length > 0 && <p role="status" className="text-body-sm text-muted-foreground">Falta: {faltantes.join(", ")}</p>}
    </FormDialogShell>
  );
}
