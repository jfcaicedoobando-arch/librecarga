import { useId } from "react";
import { useFormContext, Controller } from "react-hook-form";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { EmbarqueFormValues } from "@/features/embarques/hooks";
import { MODOS, TIPOS, INCOTERMS } from "@/constants/wizardConstants";
import type { EmbarqueValidationErrors } from "@/features/embarques/types/embarque";
import { LabelHeredable } from "./LabelHeredable";

interface Contacto {
  id: string;
  nombre: string;
  tipo: string;
  pais: string;
}

interface Cliente {
  id: string;
  nombre: string;
}

interface Props {
  clientes: Cliente[];
  clienteNombre: string;
  contactos: Contacto[];
  errors: EmbarqueValidationErrors;
  esBorrador: boolean;
}

const requisitoContactosId = "emb-contactos-requisito";

export function BloqueClienteContactos({ clientes, clienteNombre, contactos, errors, esBorrador }: Props) {
  const { register, watch, setValue } = useFormContext<EmbarqueFormValues>();
  const id = useId();
  const shipper = watch('shipper');
  const consignatario = watch('consignatario');

  // v13.303.27 — filtrar por tipo: Shipper=Exportador, Consignatario=Importador.
  // "Proveedor" es un contacto de la cadena de suministro del cliente y no aplica aquí.
  const contactosShipper = contactos.filter(ct => ct.tipo === 'Exportador');
  const contactosConsignatario = contactos.filter(ct => ct.tipo === 'Importador');
  const indicadorRequerido = esBorrador ? "" : " *";
  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <LabelHeredable field="modo" getter={(c) => c.modo} htmlFor={`${id}-modo`}>Modo de Transporte *</LabelHeredable>
          <Controller name="modo" render={({ field }) => (
            <Select value={field.value || undefined} onValueChange={field.onChange}>
              <SelectTrigger
                id={`${id}-modo`}
                aria-invalid={errors.modo ? true : undefined}
                aria-describedby={errors.modo ? `${id}-modo-error` : undefined}
                className={cn(errors.modo && 'border-destructive')}
              >
                <SelectValue placeholder="Seleccionar modo" />
              </SelectTrigger>
              <SelectContent>{MODOS.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
            </Select>
          )} />
          {errors.modo && <p id={`${id}-modo-error`} className="text-body-sm text-destructive">{errors.modo}</p>}
        </div>
        <div className="space-y-2">
          <LabelHeredable field="tipo" getter={(c) => c.tipo} htmlFor={`${id}-tipo`}>Tipo de Operación *</LabelHeredable>
          <Controller name="tipo" render={({ field }) => (
            <Select value={field.value || undefined} onValueChange={field.onChange}>
              <SelectTrigger
                id={`${id}-tipo`}
                aria-invalid={errors.tipo ? true : undefined}
                aria-describedby={errors.tipo ? `${id}-tipo-error` : undefined}
                className={cn(errors.tipo && 'border-destructive')}
              >
                <SelectValue placeholder="Seleccionar tipo" />
              </SelectTrigger>
              <SelectContent>{TIPOS.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
            </Select>
          )} />
          {errors.tipo && <p id={`${id}-tipo-error`} className="text-body-sm text-destructive">{errors.tipo}</p>}
        </div>
        <div className="space-y-2">
          <LabelHeredable field="clienteId" getter={(c) => c.cliente_id} htmlFor={`${id}-cliente`}>Cliente *</LabelHeredable>
          <Controller name="clienteId" render={({ field }) => (
            <Select value={field.value || undefined} onValueChange={field.onChange}>
              <SelectTrigger
                id={`${id}-cliente`}
                aria-invalid={errors.clienteId ? true : undefined}
                aria-describedby={errors.clienteId ? `${id}-cliente-error` : undefined}
                className={cn(errors.clienteId && 'border-destructive')}
              >
                <SelectValue placeholder="Seleccionar cliente" />
              </SelectTrigger>
              <SelectContent>{clientes.map(c => <SelectItem key={c.id} value={c.id}>{c.nombre}</SelectItem>)}</SelectContent>
            </Select>
          )} />
          {errors.clienteId && <p id={`${id}-cliente-error`} className="text-body-sm text-destructive">{errors.clienteId}</p>}
        </div>
        <div className="space-y-2">
          <LabelHeredable field="incoterm" getter={(c) => c.incoterm} htmlFor={`${id}-incoterm`}>Incoterm *</LabelHeredable>
          <Controller name="incoterm" render={({ field }) => (
            <Select value={field.value || undefined} onValueChange={field.onChange}>
              <SelectTrigger
                id={`${id}-incoterm`}
                aria-invalid={errors.incoterm ? true : undefined}
                aria-describedby={errors.incoterm ? `${id}-incoterm-error` : undefined}
                className={cn(errors.incoterm && 'border-destructive')}
              >
                <SelectValue placeholder="Seleccionar" />
              </SelectTrigger>
              <SelectContent>{INCOTERMS.map(i => <SelectItem key={i} value={i}>{i}</SelectItem>)}</SelectContent>
            </Select>
          )} />
          {errors.incoterm && <p id={`${id}-incoterm-error`} className="text-body-sm text-destructive">{errors.incoterm}</p>}
        </div>
      </div>

      <div className="space-y-2">
        <p id={requisitoContactosId} className="text-body-sm text-muted-foreground">
          Exportador y consignatario son obligatorios para confirmar el embarque.
          {esBorrador ? " Puedes guardar el borrador sin estos datos." : ""}
        </p>
        <Label htmlFor="emb-shipper">Shipper (Exportador){indicadorRequerido}</Label>
        <Controller name="shipper" render={({ field }) => (
          <Select value={field.value || undefined} onValueChange={(v) => { field.onChange(v); if (v !== '__otro__') setValue('shipperManual', ''); }}>
            <SelectTrigger
              id="emb-shipper"
              aria-describedby={requisitoContactosId}
              aria-invalid={errors.shipper ? true : undefined}
              className={cn(errors.shipper && 'border-destructive')}
            >
              <SelectValue placeholder="Seleccionar shipper" />
            </SelectTrigger>
            <SelectContent>
              {contactosShipper.length === 0 && (
                <SelectItem value="__empty__" disabled>Sin exportadores registrados — usa "Otro"</SelectItem>
              )}
              {contactosShipper.map(ct => <SelectItem key={ct.id} value={ct.id}>{ct.nombre} — {ct.tipo} ({ct.pais})</SelectItem>)}
              <SelectItem value="__otro__">Otro (escribir manualmente)</SelectItem>
            </SelectContent>
          </Select>
        )} />

        {errors.shipper && <p className="text-body-sm text-destructive">{errors.shipper}</p>}
        {shipper === '__otro__' && <Input aria-label="Nombre del exportador" placeholder="Nombre del exportador" {...register('shipperManual')} className="mt-2" />}
      </div>
      <div className="space-y-2">
        <Label htmlFor="emb-consignatario">Consignatario{indicadorRequerido}</Label>
        <Controller name="consignatario" render={({ field }) => (
          <Select value={field.value || undefined} onValueChange={(v) => { field.onChange(v); if (v !== '__otro__') setValue('consignatarioManual', ''); }}>
            <SelectTrigger
              id="emb-consignatario"
              aria-describedby={requisitoContactosId}
              aria-invalid={errors.consignatario ? true : undefined}
              className={cn(errors.consignatario && 'border-destructive')}
            >
              <SelectValue placeholder="Seleccionar consignatario" />
            </SelectTrigger>
            <SelectContent>
              {clienteNombre && <SelectItem value="__cliente__">Mismo cliente ({clienteNombre})</SelectItem>}
              {contactosConsignatario.length === 0 && (
                <SelectItem value="__empty__" disabled>Sin importadores registrados — usa "Mismo cliente" u "Otro"</SelectItem>
              )}
              {contactosConsignatario.map(ct => <SelectItem key={ct.id} value={ct.id}>{ct.nombre} — {ct.tipo} ({ct.pais})</SelectItem>)}
              <SelectItem value="__otro__">Otro (escribir manualmente)</SelectItem>
            </SelectContent>

          </Select>
        )} />
        {errors.consignatario && <p className="text-body-sm text-destructive">{errors.consignatario}</p>}
        {consignatario === '__otro__' && <Input aria-label="Nombre del consignatario" placeholder="Nombre del consignatario" {...register('consignatarioManual')} className="mt-2" />}
      </div>
    </>

  );
}
