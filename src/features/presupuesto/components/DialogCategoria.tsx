/**
 * Diálogo para crear/editar categoría presupuestal.
 */
import { useEffect, useId, useState } from "react";
import { notifySuccess } from "@/lib/ui/appFeedback";
import { FolderTree } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormField } from "@/components/shared/FormField";
import {
  useCrearCategoriaPresupuesto, useActualizarCategoriaPresupuesto,
} from "@/features/presupuesto/hooks";
import type { CategoriaPresupuesto } from "@/features/presupuesto/services";


import { notifyError } from "@/lib/ui/appFeedback";
import { getErrorMessage } from "@/lib/errors";

import type { TipoContable } from "@/features/presupuesto/types";

const TIPO_CONTABLE_OPCIONES: { value: TipoContable; label: string; descripcion: string }[] = [
  { value: "CostoDirectoEmbarque", label: "Costos directos de embarque (COGS)", descripcion: "COGS: flete, maniobras, demoras, comisiones. Va directo al costo del embarque, no cuenta como gasto fijo." },
  { value: "Administracion", label: "Gastos de administración", descripcion: "Renta, nómina admin, contador, papelería. Cuenta como gasto fijo." },
  { value: "Venta", label: "Gastos de venta", descripcion: "Comisiones de vendedor, marketing, viáticos comerciales. Cuenta como gasto fijo." },
];

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  categoria?: CategoriaPresupuesto | null;
}

export function DialogCategoria({ open, onOpenChange, categoria }: Props) {
  const crear = useCrearCategoriaPresupuesto();
  const actualizar = useActualizarCategoriaPresupuesto();
  const [nombre, setNombre] = useState("");
  const [orden, setOrden] = useState(50);
  const [activa, setActiva] = useState(true);
  const [tipoContable, setTipoContable] = useState<TipoContable>("Administracion");
  const tipoContableAyudaId = useId();

  useEffect(() => {
    if (categoria) {
      setNombre(categoria.nombre);
      setOrden(categoria.orden);
      setActiva(categoria.activa);
      setTipoContable(categoria.tipo_contable ?? "Administracion");
    } else {
      setNombre(""); setOrden(50); setActiva(true); setTipoContable("Administracion");
    }
  }, [categoria, open]);

  const submit = async () => {
    if (!nombre.trim()) return notifyError(undefined, { title: "Nombre requerido", method: "FEATURES_PRESUPUESTO_COMPONENTS_DIALOGCATEGORIA_1" });
    try {
      if (categoria) {
        await actualizar.mutateAsync({ id: categoria.id, patch: { nombre: nombre.trim(), orden, activa, tipo_contable: tipoContable } });
        notifySuccess(undefined, { title: "Categoría actualizada" });
      } else {
        await crear.mutateAsync({ nombre: nombre.trim(), orden, activa, tipo_contable: tipoContable });
        notifySuccess(undefined, { title: "Categoría creada" });
      }
      onOpenChange(false);
    } catch (e) {
      notifyError(undefined, { title: "No se pudo guardar la categoría", description: getErrorMessage(e), error: e, method: "FEATURES_PRESUPUESTO_COMPONENTS_DIALOGCATEGORIA_2" });
    }
  };

  const busy = crear.isPending || actualizar.isPending;
  const tipoActual = TIPO_CONTABLE_OPCIONES.find((o) => o.value === tipoContable);
  const isDirty = categoria
    ? (nombre !== categoria.nombre || orden !== categoria.orden || activa !== categoria.activa
      || tipoContable !== (categoria.tipo_contable ?? "Administracion"))
    : (nombre.trim().length > 0 || orden !== 50 || !activa || tipoContable !== "Administracion");

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      icon={FolderTree}
      title={`${categoria ? "Editar" : "Nueva"} categoría`}
      description="Categorías de gasto para el presupuesto y el cálculo de cobertura de gastos fijos del dashboard."
      size="lg"
      isDirty={isDirty}
      busy={busy}
      footer={
        <>
          <FormDialogCancelarBoton onCancelar={() => onOpenChange(false)} disabled={busy} />
          <Button onClick={submit} disabled={busy} loading={busy}>Guardar</Button>
        </>
      }
    >
      <div className="space-y-3">
        <div>
          <Label htmlFor="categoria-nombre">Nombre *</Label>
          <Input id="categoria-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} disabled={busy} placeholder="Ej. Servicios profesionales" />
        </div>
        <FormField label="Tipo contable" required className="space-y-0">
          <Select value={tipoContable} onValueChange={(v) => setTipoContable(v as TipoContable)} disabled={busy}>
            <SelectTrigger aria-required aria-describedby={tipoActual ? tipoContableAyudaId : undefined}><SelectValue /></SelectTrigger>
            <SelectContent>
              {TIPO_CONTABLE_OPCIONES.map((o) => (
                <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {tipoActual && <p id={tipoContableAyudaId} className="text-label text-muted-foreground mt-1">{tipoActual.descripcion}</p>}
        </FormField>
        <div>
          <Label htmlFor="categoria-orden">Orden</Label>
          <Input id="categoria-orden" type="number" inputMode="numeric" value={orden} onChange={(e) => setOrden(Number(e.target.value))} disabled={busy} />
        </div>
        <div className="flex items-center gap-2">
          <Checkbox id="categoria-activa" checked={activa} onCheckedChange={(v) => setActiva(!!v)} disabled={busy} />
          <Label htmlFor="categoria-activa" size="sm">Activa</Label>
        </div>
      </div>
    </FormDialogShell>
  );
}
