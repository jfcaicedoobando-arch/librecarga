/**
 * Bloques generales del Paso 1: categoría, origen, CSF, tipo/subtipo y contacto.
 * Bloques fiscales (RFC, país, dirección de gasto) viven en
 * `NuevoProveedorStep1FiscalFields.tsx`. Split para cumplir Power-of-10.
 */
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/shared/FormField";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Upload } from "lucide-react";
import { useRef } from "react";
import {
  MONEDAS_PROVEEDOR as MONEDAS,
  SUBTIPOS_GASTO_OPERATIVO,
  tiposProveedorPorOrigen,
} from "@/constants/proveedorConstants";
import type { Enums } from "@/types/db";
import type { useNuevoProveedorController } from "@/features/proveedor/hooks";
import { errorSubtipoGasto } from "@/features/proveedor/hooks/useNuevoProveedorController.helpers";

export type Controller = ReturnType<typeof useNuevoProveedorController>;


export function OrigenSelect({ c }: { c: Controller }) {
  return (
    <div className="space-y-2">
      <Label htmlFor="nuevo-proveedor-origen">Origen <span aria-hidden="true">*</span></Label>
      <Select value={c.form.origen_proveedor || ""} onValueChange={(v) => c.setField("origen_proveedor", v as "Nacional" | "Extranjero")}>
        <SelectTrigger id="nuevo-proveedor-origen" aria-required="true"><SelectValue placeholder="Selecciona origen" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="Nacional">Nacional</SelectItem>
          <SelectItem value="Extranjero">Extranjero</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}

export function CsfUploader({ c }: { c: Controller }) {
  const csfInputRef = useRef<HTMLInputElement>(null);
  const onChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void c.handleCsfUpload(file);
    e.target.value = "";
  };
  return (
    <div className="space-y-2 rounded-md border border-dashed border-border bg-muted/40 p-3">
      <Label htmlFor="nuevo-proveedor-csf" className="text-body">Cargar Constancia de Situación Fiscal (PDF)</Label>
      <p className="text-body-sm text-muted-foreground">
        Opcional. Extraemos automáticamente nombre y RFC desde la CSF del SAT. El PDF se usa para prellenar; adjúntalo desde la ficha si lo necesitas en el expediente.
      </p>
      <input id="nuevo-proveedor-csf" ref={csfInputRef} type="file" accept="application/pdf" className="hidden" onChange={onChange} />
      {c.csfNombre && !c.csfLoading && (
        <p role="status" className="text-body-sm text-muted-foreground break-words">Datos extraídos de {c.csfNombre}. Revisa nombre y RFC.</p>
      )}
      <Button type="button" variant="outline" size="sm" disabled={c.csfLoading} loading={c.csfLoading} onClick={() => csfInputRef.current?.click()}>
        {c.csfLoading ? "Procesando…" : (<><Upload className="size-4 mr-2" /> {c.csfNombre ? "Cambiar PDF" : "Subir CSF"}</>)}
      </Button>
    </div>
  );
}

export function TipoLogisticoSelect({ c }: { c: Controller }) {
  const tipos = tiposProveedorPorOrigen(c.form.origen_proveedor, c.form.tipo);
  return (
    <div className="space-y-2">
      <Label htmlFor="nuevo-proveedor-tipo">Tipo <span aria-hidden="true">*</span></Label>
      <Select value={c.form.tipo ?? ""} onValueChange={c.handleTipoChange}>
        <SelectTrigger id="nuevo-proveedor-tipo" aria-required="true"><SelectValue placeholder="Selecciona tipo" /></SelectTrigger>
        <SelectContent>
          {tipos.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}

export function SubtipoGastoSelect({ c }: { c: Controller }) {
  return (
    <FormField label="Subtipo de gasto" htmlFor="nuevo-proveedor-subtipo" required error={errorSubtipoGasto(c.form)}>
      <Select value={c.form.subtipo_gasto ?? ""} onValueChange={c.handleSubtipoGastoChange}>
        <SelectTrigger aria-required="true"><SelectValue placeholder="Selecciona subtipo" /></SelectTrigger>
        <SelectContent>
          {SUBTIPOS_GASTO_OPERATIVO.map((s) => (
            <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  );
}

export function ContactoFields({ c }: { c: Controller }) {
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor="nuevo-proveedor-contacto">Contacto</Label>
        <Input id="nuevo-proveedor-contacto" name="contacto" autoComplete="off" value={c.form.contacto} onChange={(e) => c.setField("contacto", e.target.value)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="nuevo-proveedor-email">Email</Label>
        <Input id="nuevo-proveedor-email" name="email" type="email" autoComplete="email" spellCheck={false} value={c.form.email} onChange={(e) => c.setField("email", e.target.value)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="nuevo-proveedor-telefono">Teléfono</Label>
        <Input id="nuevo-proveedor-telefono" name="telefono" type="tel" autoComplete="tel" value={c.form.telefono} onChange={(e) => c.setField("telefono", e.target.value)} />
      </div>
      {!c.isGasto && (
        <div className="space-y-2">
          <Label htmlFor="nuevo-proveedor-moneda">Moneda Preferida</Label>
          <Select value={c.form.moneda_preferida} onValueChange={(v) => c.setField("moneda_preferida", v as Enums<"moneda">)}>
            <SelectTrigger id="nuevo-proveedor-moneda"><SelectValue /></SelectTrigger>
            <SelectContent>
              {MONEDAS.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      )}
      {/* v13.315.8 (QW2) — días de crédito por defecto que se heredarán a las facturas. */}
      <div className="space-y-2">
        <Label htmlFor="nuevo-proveedor-dias-credito">Días de crédito</Label>
        <Input
          id="nuevo-proveedor-dias-credito"
          name="dias_credito"
          type="number"
          inputMode="numeric"
          min={0}
          value={c.form.dias_credito ?? 0}
          onChange={(e) => c.setField("dias_credito", Number(e.target.value) || 0)}
        />
      </div>
    </>
  );
}
