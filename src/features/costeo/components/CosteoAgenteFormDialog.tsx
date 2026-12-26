/**
 * Diálogo de alta/edición de Agente de costeo.
 * Migrado a FormDialogShell (Ola 2 — Costeo).
 */
import { Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { AltaRapidaProveedorAgente } from "./AltaRapidaProveedorAgente";
import type { CosteoAgenteInput } from "@/features/costeo/services/agentes";

interface ProveedorAgente {
  id: string;
  nombre: string;
  pais: string | null;
}

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  editando: boolean;
  form: CosteoAgenteInput;
  setForm: (f: CosteoAgenteInput) => void;
  proveedores: ProveedorAgente[];
  intentoEnvio: boolean;
  isDirty?: boolean;
  isPending: boolean;
  onSubmit: (e: React.FormEvent) => void;
}

interface IdentidadProps {
  editando: boolean;
  form: CosteoAgenteInput;
  setForm: (f: CosteoAgenteInput) => void;
  proveedores: ProveedorAgente[];
  proveedorInvalido: boolean;
  nombreInvalido: boolean;
}

function AgenteIdentidadFields({ editando, form, setForm, proveedores, proveedorInvalido, nombreInvalido }: IdentidadProps) {
  return (
    <FormDialogSection cols={1} flat>
      <div>
        <div className="flex items-center justify-between gap-2 mb-1">
          <Label htmlFor="agente-proveedor">Proveedor (Agente de Carga) *</Label>
          {!editando && (
            <AltaRapidaProveedorAgente
              onCreado={(p) =>
                setForm({
                  ...form,
                  proveedor_id: p.id,
                  nombre: form.nombre || p.nombre,
                  pais: p.pais || form.pais,
                })
              }
            />
          )}
        </div>
        <Select
          value={form.proveedor_id || undefined}
          onValueChange={(v) => {
            const p = proveedores.find((x) => x.id === v);
            setForm({
              ...form,
              proveedor_id: v,
              nombre: form.nombre || (p?.nombre ?? ""),
              pais: p?.pais || form.pais,
            });
          }}
        >
          <SelectTrigger
            id="agente-proveedor"
            aria-invalid={proveedorInvalido || undefined}
            aria-describedby={proveedorInvalido ? "agente-proveedor-error" : undefined}
            className={proveedorInvalido ? "border-destructive" : undefined}
          >
            <SelectValue placeholder="Selecciona proveedor" />
          </SelectTrigger>
          <SelectContent>
            {proveedores.length === 0 && (
              <SelectItem value="__empty" disabled>
                Sin proveedores tipo "Agente de Carga". Créalos en Directorio → Proveedores.
              </SelectItem>
            )}
            {proveedores.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.nombre} {p.pais ? `· ${p.pais}` : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {proveedorInvalido && (
          <p id="agente-proveedor-error" role="alert" className="mt-1 text-body-sm text-destructive">
            Selecciona un proveedor tipo Agente de Carga.
          </p>
        )}
      </div>
      <div>
        <Label htmlFor="agente-nombre">Nombre comercial *</Label>
        <Input
          id="agente-nombre"
          value={form.nombre}
          aria-invalid={nombreInvalido || undefined}
          aria-describedby={nombreInvalido ? "agente-nombre-error" : undefined}
          className={nombreInvalido ? "border-destructive" : undefined}
          onChange={(e) => setForm({ ...form, nombre: e.target.value })}
        />
        {nombreInvalido && (
          <p id="agente-nombre-error" role="alert" className="mt-1 text-body-sm text-destructive">
            Captura el nombre comercial del agente.
          </p>
        )}
      </div>
    </FormDialogSection>
  );
}

export function CosteoAgenteFormDialog({
  open, onOpenChange, editando, form, setForm, proveedores, intentoEnvio, isDirty = false, isPending, onSubmit,
}: Props) {
  const proveedorInvalido = intentoEnvio && !form.proveedor_id;
  const nombreInvalido = intentoEnvio && !form.nombre.trim();

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      busy={isPending}
      isDirty={isDirty}
      icon={Users}
      title={editando ? "Editar agente" : "Nuevo agente"}
      description={
        editando
          ? "Modifica los datos del agente de carga."
          : "Registra un nuevo agente de carga con sus datos de contacto."
      }
      size="xl"
      footer={
        <>
          <FormDialogCancelarBoton onCancelar={() => onOpenChange(false)} disabled={isPending} />
          <Button type="submit" form="agente-form" disabled={isPending} loading={isPending}>
            {editando ? "Actualizar" : "Guardar"}
          </Button>
        </>
      }
    >
      <form id="agente-form" noValidate onSubmit={onSubmit} className="space-y-4">
        <AgenteIdentidadFields
          editando={editando}
          form={form}
          setForm={setForm}
          proveedores={proveedores}
          proveedorInvalido={proveedorInvalido}
          nombreInvalido={nombreInvalido}
        />

        <FormDialogSection cols={2} flat>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label htmlFor="agente-pais">País</Label>
              <Input id="agente-pais" value={form.pais ?? ""} onChange={(e) => setForm({ ...form, pais: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="agente-dias">Días de crédito</Label>
              <Input id="agente-dias" type="number" min={0} value={form.dias_credito} onChange={(e) => setForm({ ...form, dias_credito: Number(e.target.value) || 0 })} />
            </div>
          </div>
        </FormDialogSection>

        <FormDialogSection cols={1} flat>
          <div>
            <Label htmlFor="agente-contacto">Contacto</Label>
            <Input id="agente-contacto" value={form.contacto_tarifario ?? ""} onChange={(e) => setForm({ ...form, contacto_tarifario: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="agente-email">Email</Label>
            <Input id="agente-email" type="email" value={form.email ?? ""} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </div>
          <div className="flex items-center gap-2">
            <Switch id="agente-activo" checked={form.activo ?? true} onCheckedChange={(v) => setForm({ ...form, activo: v })} />
            <Label htmlFor="agente-activo">Activo</Label>
          </div>
        </FormDialogSection>
      </form>
    </FormDialogShell>
  );
}
