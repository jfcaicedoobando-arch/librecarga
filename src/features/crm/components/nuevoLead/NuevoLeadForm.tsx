import { Input } from "@/components/ui/input";
import { FIELD_ERROR_CLASS } from "@/components/ui/field.tokens";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import VendedorSelect from "@/features/crm/components/VendedorSelect";
import {
  LEAD_ESTADOS_MANUALES, LEAD_FUENTES, type CrmLeadEstado, type CrmLeadFuente,
} from "@/features/crm/hooks";

export interface LeadFormState {
  empresa: string;
  contacto: string;
  email: string;
  telefono: string;
  ciudad: string;
  pais: string;
  fuente: CrmLeadFuente;
  estado: CrmLeadEstado;
  interes_modo: string;
  notas: string;
  vendedor_id: string | null;
  vendedor_email: string;
}

interface Props {
  form: LeadFormState;
  setForm: React.Dispatch<React.SetStateAction<LeadFormState>>;
  autoActividad: boolean;
  setAutoActividad: (v: boolean) => void;
  /** Mensaje inline cuando el correo capturado no tiene forma válida. */
  emailError?: string;
  /** Mensaje inline cuando se intentó guardar sin empresa (VIS-20260908-04). */
  empresaError?: string;
}

export function NuevoLeadForm({ form, setForm, autoActividad, setAutoActividad, emailError, empresaError }: Props) {
  const set = <K extends keyof LeadFormState>(k: K, v: LeadFormState[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div className="sm:col-span-2 space-y-1">
        <Label htmlFor="nuevo-lead-empresa">Empresa *</Label>
        <Input
          id="nuevo-lead-empresa"
          value={form.empresa}
          onChange={(e) => set("empresa", e.target.value)}
          aria-required="true"
          aria-invalid={Boolean(empresaError)}
          aria-describedby={empresaError ? "nuevo-lead-empresa-error" : undefined}
        />
        {empresaError && (
          <p id="nuevo-lead-empresa-error" role="alert" className={FIELD_ERROR_CLASS}>
            {empresaError}
          </p>
        )}
      </div>
      <div className="space-y-1">
        <Label htmlFor="nuevo-lead-contacto">Contacto</Label>
        <Input id="nuevo-lead-contacto" value={form.contacto} onChange={(e) => set("contacto", e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="nuevo-lead-email">Correo</Label>
        <Input
          id="nuevo-lead-email"
          name="email"
          type="email"
          autoComplete="email"
          spellCheck={false}
          value={form.email}
          onChange={(e) => set("email", e.target.value)}
          aria-invalid={Boolean(emailError)}
          aria-describedby={emailError ? "nuevo-lead-email-error" : undefined}
        />
        {emailError && (
          <p id="nuevo-lead-email-error" role="alert" className={FIELD_ERROR_CLASS}>
            {emailError}
          </p>
        )}
      </div>
      <div className="space-y-1">
        <Label htmlFor="nuevo-lead-telefono">Teléfono</Label>
        <Input id="nuevo-lead-telefono" value={form.telefono} onChange={(e) => set("telefono", e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="nuevo-lead-ciudad">Ciudad</Label>
        <Input id="nuevo-lead-ciudad" value={form.ciudad} onChange={(e) => set("ciudad", e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="nuevo-lead-pais">País</Label>
        <Input id="nuevo-lead-pais" value={form.pais} onChange={(e) => set("pais", e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="nuevo-lead-interes-modo">Interés (modo)</Label>
        <Input
          id="nuevo-lead-interes-modo"
          placeholder="Marítimo / Aéreo / Terrestre…"
          value={form.interes_modo}
          onChange={(e) => set("interes_modo", e.target.value)}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="nuevo-lead-origen">Origen</Label>
        <Select value={form.fuente} onValueChange={(v) => set("fuente", v as CrmLeadFuente)}>
          <SelectTrigger id="nuevo-lead-origen"><SelectValue /></SelectTrigger>
          <SelectContent>
            {LEAD_FUENTES.map((f) => <SelectItem key={f} value={f}>{f}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="nuevo-lead-estado">Estado</Label>
        <Select value={form.estado} onValueChange={(v) => set("estado", v as CrmLeadEstado)}>
          <SelectTrigger id="nuevo-lead-estado"><SelectValue /></SelectTrigger>
          <SelectContent>
            {/* v13.823.62: sólo estados manuales; los derivados los pone el ERP. */}
            {LEAD_ESTADOS_MANUALES.map((s) => (
              <SelectItem key={s} value={s}>{s}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="sm:col-span-2">
        <VendedorSelect
          value={form.vendedor_id}
          email={form.vendedor_email}
          onChange={(id, email) => setForm((f) => ({ ...f, vendedor_id: id, vendedor_email: email }))}
        />
      </div>
      <div className="sm:col-span-2 space-y-1">
        <Label htmlFor="nuevo-lead-notas">Notas</Label>
        <Textarea
          id="nuevo-lead-notas"
          rows={3}
          value={form.notas}
          onChange={(e) => set("notas", e.target.value)}
        />
      </div>
      <div className="sm:col-span-2 flex items-center gap-2 pt-1">
        <Checkbox
          id="auto-act-lead"
          checked={autoActividad}
          onCheckedChange={(v) => setAutoActividad(v === true)}
        />
        <Label size="sm" htmlFor="auto-act-lead" className="cursor-pointer">
          Crear actividad de seguimiento (llamada, próximo día hábil 9:00)
        </Label>
      </div>
    </div>
  );
}
