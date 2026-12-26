/**
 * Grilla de campos del formulario de oportunidad.
 * Extraído de `NuevaOportunidadDialog.tsx`.
 */
import { Input } from "@/components/ui/input";
import { MSG_SIN_ETAPA_ABIERTA } from "@/features/crm/domain/oportunidadFormHelpers";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { FormField } from "@/components/shared/FormField";
import VendedorSelect from "@/features/crm/components/VendedorSelect";
import SelectorOrigenOportunidad from "./SelectorOrigenOportunidad";
import OportunidadMetasFields from "./OportunidadMetasFields";
import OportunidadMontosFields from "./OportunidadMontosFields";
import OportunidadRutaFields from "./OportunidadRutaFields";
import { OportunidadEmpresaField } from "./OportunidadEmpresaField";
import { useNombreProspecto } from "@/features/crm/hooks/useNombreProspecto";
import type { OrigenClienteForzado } from "@/features/crm/hooks/useOrigenClienteForzado";
import { OrigenEmpresaEstado } from "./OrigenEmpresaEstado";
import type { OportunidadFormState } from "@/features/crm/hooks";

interface Etapa {
  id: string;
  nombre: string;
  probabilidad_default: number;
  tipo?: string;
}

interface ClienteOption {
  id: string;
  nombre: string;
}

interface Props {
  form: OportunidadFormState;
  setForm: React.Dispatch<React.SetStateAction<OportunidadFormState>>;
  set: <K extends keyof OportunidadFormState>(k: K, v: OportunidadFormState[K]) => void;
  etapas: Etapa[];
  clientes: ClienteOption[];
  isEdit: boolean;
  margenBloqueado?: boolean;
  origenEmpresa?: OrigenClienteForzado;
  autoActividad: boolean;
  setAutoActividad: (v: boolean) => void;
  disabled?: boolean;
  onFechaInvalidaChange?: (invalid: boolean) => void;
}

function origenBloqueado(isEdit: boolean, origenEmpresa?: OrigenClienteForzado) {
  return isEdit || Boolean(origenEmpresa?.cargando) || Boolean(origenEmpresa?.error) || Boolean(origenEmpresa?.clienteForzado);
}

export default function OportunidadFormFields({
  form, setForm, set, etapas, clientes, isEdit, margenBloqueado = false, origenEmpresa, autoActividad, setAutoActividad,
  disabled, onFechaInvalidaChange,
}: Props) {
  const etapaSel = etapas.find((e) => e.id === form.etapa_id);
  const esGanada = etapaSel?.tipo === "ganada";
  // El nombre del lead no vive en `crm_oportunidades`: al editar se hidrata
  // sólo la etiqueta para poder verificar el vínculo antes de guardar.
  const faltaNombreLead = form.origen_tipo === "prospecto" && !form.lead_nombre;
  const { data: nombreLeadHidratado } = useNombreProspecto(
    faltaNombreLead ? form.lead_id : null,
  );
  const leadNombreVisible = form.lead_nombre || nombreLeadHidratado || "";
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {/* Fase 2 rediseño CRM: el origen (prospecto o cliente) es obligatorio. */}
      <SelectorOrigenOportunidad
        origenTipo={form.origen_tipo}
        onOrigenTipoChange={(t) =>
          setForm((f) => ({
            ...f,
            origen_tipo: t,
            lead_id: t === "prospecto" ? f.lead_id : null,
            lead_nombre: t === "prospecto" ? f.lead_nombre : "",
            cliente_id: t === "cliente" ? f.cliente_id : null,
            cliente_nombre: t === "cliente" ? f.cliente_nombre : "",
          }))
        }
        leadId={form.lead_id}
        leadNombre={leadNombreVisible}
        onProspecto={(p) =>
          setForm((f) => ({
            ...f,
            lead_id: p.id,
            lead_nombre: p.empresa,
            nombre: f.nombre.trim() ? f.nombre : `Oportunidad ${p.empresa}`,
            vendedor_id: p.vendedorId ?? f.vendedor_id,
            vendedor_email: p.vendedorEmail ?? f.vendedor_email,
          }))
        }
        clienteId={form.cliente_id}
        clienteNombre={form.cliente_nombre}
        onCliente={(c) =>
          setForm((f) => ({
            ...f,
            cliente_id: c.id,
            cliente_nombre: c.nombre,
            nombre: f.nombre.trim() ? f.nombre : `Oportunidad ${c.nombre}`,
          }))
        }
        clientes={clientes}
        readOnly={origenBloqueado(isEdit, origenEmpresa)}
      />
      <div className="sm:col-span-2 space-y-1">
        <Label htmlFor="op-nombre">Nombre *</Label>
        <Input id="op-nombre" value={form.nombre} onChange={(e) => set("nombre", e.target.value)} />
      </div>
      {!isEdit && <div className="sm:col-span-2">
        <OportunidadEmpresaField
          empresa={form.empresa_id ? { id: form.empresa_id, nombre: form.empresa_nombre } : null}
          onChange={(e) => setForm((f) => {
            if (f.empresa_id === e.id) return f;
            // Primera selección: conserva el origen precargado (p. ej. desde el prospecto).
            if (!f.empresa_id) return { ...f, empresa_id: e.id, empresa_nombre: e.nombre };
            return {
              ...f, empresa_id: e.id, empresa_nombre: e.nombre, origen_tipo: "prospecto",
              lead_id: null, lead_nombre: "", cliente_id: null, cliente_nombre: "",
            };
          })}
        />
      </div>}
      {!isEdit && origenEmpresa && <OrigenEmpresaEstado consulta={origenEmpresa} />}
      <div className="space-y-1">
        <Label htmlFor="op-etapa">Etapa *</Label>
        {/*
          v13.823.52 — la etapa SIEMPRE es de sólo lectura: al crear se usa la
          primera etapa abierta (nunca Ganada/Perdida) y moverla después debe
          pasar por la acción canónica del pipeline (Kanban/detalle), que exige
          motivo de pérdida y fuerza la probabilidad terminal.
        */}
        <Input
          id="op-etapa"
          value={etapas.find((e) => e.id === form.etapa_id)?.nombre ?? "—"}
          readOnly
          disabled
        />
        {isEdit && (
          <p className="text-label text-muted-foreground">
            La etapa se cambia desde el tablero o detalle del pipeline.
          </p>
        )}
        {/* v13.823.53 — sin etapas abiertas no se puede crear ni mostrar etapa. */}
        {!form.etapa_id && (
          <p role="alert" className="text-body-sm text-destructive">{MSG_SIN_ETAPA_ABIERTA}</p>
        )}
      </div>

      <OportunidadMontosFields form={form} set={set} esGanada={esGanada} disabled={disabled} onFechaInvalidaChange={onFechaInvalidaChange} />
      <OportunidadRutaFields form={form} set={set} setForm={setForm} />
      <OportunidadMetasFields form={form} set={set} margenBloqueado={margenBloqueado} />
      <div className="sm:col-span-2">
        <VendedorSelect
          value={form.vendedor_id}
          email={form.vendedor_email}
          onChange={(id, email) => setForm((f) => ({ ...f, vendedor_id: id, vendedor_email: email }))}
        />
      </div>

      <FormField label="Notas" className="sm:col-span-2 space-y-1">
        <Textarea rows={3} value={form.notas} onChange={(e) => set("notas", e.target.value)} />
      </FormField>
      {!isEdit && (
        <div className="sm:col-span-2 flex items-center gap-2 pt-1">
          <Checkbox
            id="auto-act-op"
            checked={autoActividad}
            onCheckedChange={(v) => setAutoActividad(v === true)}
          />
          <Label size="sm" htmlFor="auto-act-op" className="cursor-pointer">
            Crear actividad de seguimiento (tarea, próximo día hábil 9:00)
          </Label>
        </div>
      )}
    </div>
  );
}
