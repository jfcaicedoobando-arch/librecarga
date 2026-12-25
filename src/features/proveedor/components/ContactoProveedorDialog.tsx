import { clavesPropias } from "@/lib/domain/clavesPropias";
/**
 * Ola 4 — Alta/edición de un contacto del proveedor.
 * Mismo shell de formulario que el resto del ERP.
 */
import { useEffect, useState } from "react";
import { UserPlus } from "lucide-react";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { FormField } from "@/components/shared/FormField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  CONTACTO_PROVEEDOR_VACIO,
  contactoAForm,
  errorContactoProveedor,
  type ContactoProveedor,
  type ContactoProveedorForm,
} from "@/features/proveedor/domain/contactosProveedor";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contacto: ContactoProveedor | null;
  isPending: boolean;
  onGuardar: (form: ContactoProveedorForm) => void;
}

const FORM_ID = "form-contacto-proveedor";

export function ContactoProveedorDialog({
  open, onOpenChange, contacto, isPending, onGuardar,
}: Props) {
  const inicial = contacto ? contactoAForm(contacto) : CONTACTO_PROVEEDOR_VACIO;
  const [form, setForm] = useState<ContactoProveedorForm>(inicial);
  const isDirty = clavesPropias(inicial)
    .some((campo) => inicial[campo] !== form[campo]);
  const [validar, setValidar] = useState(false);
  const error = validar ? errorContactoProveedor(form) : null;
  const errorMedio = error?.campo === "medio" ? error.mensaje : undefined;

  useEffect(() => {
    if (!open) return;
    setForm(contacto ? contactoAForm(contacto) : CONTACTO_PROVEEDOR_VACIO);
    setValidar(false);
  }, [open, contacto]);

  const set = <K extends keyof ContactoProveedorForm>(
    campo: K,
    valor: ContactoProveedorForm[K],
  ) => setForm((prev) => ({ ...prev, [campo]: valor }));

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isPending) return;
    if (errorContactoProveedor(form)) { setValidar(true); return; }
    setValidar(false);
    onGuardar(form);
  };

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      isDirty={isDirty}
      busy={isPending}
      icon={UserPlus}
      title={contacto ? "Editar contacto" : "Nuevo contacto del proveedor"}
      description="Registra a las personas con quienes operas: pagos, tráfico, facturación."
      size="md"
      formId={FORM_ID}
      onSubmit={onSubmit}
      footer={
        <>
          <FormDialogCancelarBoton onCancelar={() => onOpenChange(false)} disabled={isPending} />
          <Button type="submit" form={FORM_ID} formNoValidate loading={isPending}>
            Guardar contacto
          </Button>
        </>
      }
    >
      <FormDialogSection title="Persona" flat>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Nombre" required error={error?.campo === "nombre" ? error.mensaje : undefined}>
            <Input id="cp-nombre" aria-required="true" autoComplete="name" value={form.nombre}
              onChange={(e) => set("nombre", e.target.value)} />
          </FormField>
          <div className="space-y-2">
            <Label htmlFor="cp-puesto">Puesto</Label>
            <Input id="cp-puesto" autoComplete="organization-title" value={form.puesto}
              onChange={(e) => set("puesto", e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="cp-area">Área</Label>
            <Input id="cp-area" value={form.area} placeholder="Tráfico, Cobranza, Ventas…"
              onChange={(e) => set("area", e.target.value)} />
          </div>
        </div>
      </FormDialogSection>

      <FormDialogSection title="Medios de contacto" description="Captura al menos correo o teléfono." flat>
        <div className="grid gap-4 sm:grid-cols-3">
          <FormField label="Correo" className="sm:col-span-2" error={error?.campo === "correo" ? error.mensaje : undefined}>
            <Input id="cp-email" type="email" spellCheck={false} autoComplete="email" value={form.email}
              aria-describedby={errorMedio ? "cp-medio-error" : undefined}
              onChange={(e) => set("email", e.target.value)} />
          </FormField>
          <div className="space-y-2">
            <Label htmlFor="cp-tel">Teléfono</Label>
            <Input id="cp-tel" type="tel" autoComplete="tel" value={form.telefono}
              aria-describedby={errorMedio ? "cp-medio-error" : undefined}
              onChange={(e) => set("telefono", e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="cp-ext">Extensión</Label>
            <Input id="cp-ext" value={form.extension}
              onChange={(e) => set("extension", e.target.value)} />
          </div>
        </div>
        {errorMedio && <p id="cp-medio-error" role="alert" className="text-body-sm text-destructive">{errorMedio}</p>}
      </FormDialogSection>

      <FormDialogSection
        title="Preferencias"
        description="El contacto principal es el que usamos por defecto para avisos y envíos."
        cols={1}
      >
        <div className="flex items-center justify-between py-1">
          <Label htmlFor="cp-principal">Contacto principal</Label>
          <Switch id="cp-principal" checked={form.es_principal}
            onCheckedChange={(v) => set("es_principal", v)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="cp-notas">Notas (opcional)</Label>
          <Textarea id="cp-notas" rows={3} value={form.notas}
            onChange={(e) => set("notas", e.target.value)} />
        </div>
      </FormDialogSection>
    </FormDialogShell>
  );
}
