import { useState, useEffect, useRef } from "react";
import { User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { FormField } from "@/components/shared/FormField";
import { emailSchema } from "@/lib/validation/mutationSchemas.shared";
import type { Tables, Enums } from "@/types/db";
type ContactoCliente = Tables<'contactos_cliente'>;
type TipoContacto = Enums<'tipo_contacto'>;

const TIPOS_CONTACTO: TipoContacto[] = ['Exportador', 'Importador'];

/** Normaliza a cadena: filas legacy o entradas sin valor no deben viajar como null. */
const texto = (v: string | null | undefined): string => (typeof v === 'string' ? v : '');

const emptyForm = {
  nombre: '', rfc: '', tipo: 'Exportador' as TipoContacto, pais: '', ciudad: '', direccion: '', contacto: '', email: '', telefono: '',
};

function valoresContacto(contacto: ContactoCliente | null): typeof emptyForm {
  if (!contacto) return emptyForm;
  return {
    nombre: texto(contacto.nombre), rfc: texto(contacto.rfc), tipo: contacto.tipo ?? 'Exportador',
    pais: texto(contacto.pais), ciudad: texto(contacto.ciudad), direccion: texto(contacto.direccion),
    contacto: texto(contacto.contacto), email: texto(contacto.email), telefono: texto(contacto.telefono),
  };
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contacto: ContactoCliente | null;
  onSave: (data: typeof emptyForm, editingId: string | null) => Promise<void>;
  isSaving: boolean;
}

export default function DialogContacto({ open, onOpenChange, contacto, onSave, isSaving }: Props) {
  const [form, setForm] = useState(() => valoresContacto(contacto));
  const [validarCorreo, setValidarCorreo] = useState(false);
  const correoRef = useRef<HTMLInputElement>(null);
  const correoValido = emailSchema.safeParse(texto(form.email).trim()).success;
  const isDirty = JSON.stringify(form) !== JSON.stringify(valoresContacto(contacto));

  useEffect(() => {
    setForm(valoresContacto(contacto));
    setValidarCorreo(false);
  }, [contacto, open]);

  const handleChange = (field: string, value: string) => setForm(prev => ({ ...prev, [field]: value }));

  const handleSubmit = async () => {
    const nombre = texto(form.nombre).trim();
    if (!nombre || isSaving) return;
    if (!correoValido) {
      setValidarCorreo(true);
      correoRef.current?.focus();
      return;
    }
    // Las columnas de texto son NOT NULL en la base: nunca enviamos null/undefined.
    await onSave(
      {
        nombre,
        rfc: texto(form.rfc).trim(),
        tipo: form.tipo ?? 'Exportador',
        pais: texto(form.pais).trim(),
        ciudad: texto(form.ciudad).trim(),
        direccion: texto(form.direccion).trim(),
        contacto: texto(form.contacto).trim(),
        email: texto(form.email).trim(),
        telefono: texto(form.telefono).trim(),
      },
      contacto?.id ?? null,
    );
  };

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      icon={User}
      title={contacto ? 'Editar Contacto' : 'Nuevo Contacto'}
      description="Exportador o importador asociado a este cliente."
      size="lg"
      isDirty={isDirty}
      busy={isSaving}
      formId="contacto-cliente-form"
      onSubmit={(e) => { e.preventDefault(); void handleSubmit(); }}
      footer={
        <>
          <FormDialogCancelarBoton onCancelar={() => onOpenChange(false)} disabled={isSaving} />
          <Button type="submit" form="contacto-cliente-form" formNoValidate disabled={!form.nombre.trim()} loading={isSaving}>
            {contacto ? 'Guardar Cambios' : 'Agregar'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          <Label htmlFor="contacto-nombre">Nombre<span className="text-destructive ml-0.5">*</span></Label>
          <Input id="contacto-nombre" name="nombre" autoComplete="name" value={form.nombre} onChange={e => handleChange('nombre', e.target.value)} className="mt-1" />
        </div>
        <div>
          <Label htmlFor="contacto-tipo">Tipo</Label>
          <Select value={form.tipo} onValueChange={v => handleChange('tipo', v)}>
            <SelectTrigger id="contacto-tipo" aria-describedby="contacto-tipo-ayuda" className="mt-1"><SelectValue /></SelectTrigger>
            <SelectContent>{TIPOS_CONTACTO.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
          </Select>
          <p id="contacto-tipo-ayuda" className="mt-1 text-label text-muted-foreground">Elige su papel en el embarque. Exportador envía la mercancía e Importador la recibe.</p>
        </div>
        <div><Label htmlFor="contacto-rfc">Tax ID</Label><Input id="contacto-rfc" name="rfc" autoComplete="off" spellCheck={false} value={form.rfc} onChange={e => handleChange('rfc', e.target.value)} className="mt-1" /></div>
        <div><Label htmlFor="contacto-pais">País</Label><Input id="contacto-pais" name="pais" autoComplete="country-name" value={form.pais} onChange={e => handleChange('pais', e.target.value)} className="mt-1" /></div>
        <div><Label htmlFor="contacto-ciudad">Ciudad</Label><Input id="contacto-ciudad" name="ciudad" autoComplete="address-level2" value={form.ciudad} onChange={e => handleChange('ciudad', e.target.value)} className="mt-1" /></div>
        <div className="sm:col-span-2"><Label htmlFor="contacto-direccion">Dirección</Label><Input id="contacto-direccion" name="direccion" autoComplete="street-address" value={form.direccion} onChange={e => handleChange('direccion', e.target.value)} className="mt-1" /></div>
        <div><Label htmlFor="contacto-contacto">Contacto</Label><Input id="contacto-contacto" name="contacto" autoComplete="off" value={form.contacto} onChange={e => handleChange('contacto', e.target.value)} className="mt-1" /></div>
        <FormField label="Correo" error={validarCorreo && !correoValido ? "Captura una dirección de correo válida." : undefined}>
          <Input id="contacto-email" ref={correoRef} name="email" type="email" autoComplete="email" spellCheck={false} value={form.email}
            onBlur={() => setValidarCorreo(true)} onChange={e => handleChange("email", e.target.value)} />
        </FormField>
        <div><Label htmlFor="contacto-telefono">Teléfono</Label><Input id="contacto-telefono" name="telefono" type="tel" autoComplete="tel" value={form.telefono} onChange={e => handleChange('telefono', e.target.value)} className="mt-1" /></div>
      </div>
    </FormDialogShell>
  );
}
