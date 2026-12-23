import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { useState, useEffect, useLayoutEffect, useRef, useId } from "react";
import { notifySuccess } from "@/lib/ui/appFeedback";
import { AlertCircle, UserCog } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { REGIMENES_FISCALES_SAT } from "@/constants/regimenFiscalSAT";
import { USOS_CFDI_SAT } from "@/constants/catalogosSAT";
import { CsfDropZone } from "@/features/cliente/components/NuevoClienteFormPieces";
import { parseCsf } from "@/features/cliente/services/csf";
import { notifyError } from "@/lib/ui/appFeedback";
import { normalizarRazonSocial } from "@/lib/text/razonSocial";
import { CondicionesCreditoSection } from "./CondicionesCreditoSection";
import { ComisionClienteSection } from "./ComisionClienteSection";
import { TipoClienteSection } from "./TipoClienteSection";
import { AutorizacionClienteSection } from "./AutorizacionClienteSection";
import { usePermissions } from "@/hooks/shared";
import { getErrorMessage } from "@/lib/errors";
import { TextField, type ClienteData } from "./DialogEditarClientePieces";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cliente: ClienteData;
  onSave: (data: ClienteData) => Promise<void>;
  isSaving: boolean;
}

export default function DialogEditarCliente({ open, onOpenChange, cliente, onSave, isSaving }: Props) {
  const { organizationId } = useOrgActiva();
  const { canConfigurarAutorizacionCliente } = usePermissions();
  const fiscalId = useId();
  const [form, setForm] = useState<ClienteData>(cliente);
  const [original, setOriginal] = useState<ClienteData>(cliente);
  const [csfFileName, setCsfFileName] = useState<string | null>(null);
  const [parsingCsf, setParsingCsf] = useState(false);

  // v13.624.1 — El formulario se reinicia SÓLO en el flanco de apertura del
  // modal. Antes se reiniciaba también cuando llegaba un refetch del cliente,
  // lo que hacía "parpadear" los interruptores con los valores anteriores.
  const abiertoPrev = useRef(false);
  const lecturaActual = useRef(0);
  useEffect(() => {
    if (open && !abiertoPrev.current) {
      setForm(cliente);
      setOriginal(cliente);
      setCsfFileName(null);
      setParsingCsf(false);
    }
    if (!open) lecturaActual.current += 1;
    abiertoPrev.current = open;
  }, [open, cliente]);

  const prevScope = useRef(organizationId);
  useLayoutEffect(() => {
    if (prevScope.current !== organizationId) {
      prevScope.current = organizationId;
      setCsfFileName(null);
      setParsingCsf(false);
    }
    return () => { lecturaActual.current += 1; };
  }, [organizationId]);

  const handleCsfFile = async (file: File | null) => {
    if (!file || isSaving) return;
    const id = ++lecturaActual.current;
    setParsingCsf(true);
    setCsfFileName(file.name);
    try {
      const data = await parseCsf(file, organizationId);
      if (id !== lecturaActual.current) return;
      setForm((prev) => ({
        ...prev,
        nombre: normalizarRazonSocial(data.nombre) || prev.nombre,
        rfc: data.rfc?.trim() || prev.rfc,
        cp: data.cp?.trim() || prev.cp,
        direccion: data.direccion?.trim() || prev.direccion,
        ciudad: data.ciudad?.trim() || prev.ciudad,
        estado: data.estado?.trim() || prev.estado,
        regimen_fiscal: data.regimen_fiscal?.trim() || prev.regimen_fiscal,
      }));
      notifySuccess(undefined, { title: "CSF procesada. Verifica los datos actualizados antes de guardar." });
    } catch (err) {
      if (id !== lecturaActual.current) return;
      setCsfFileName(null);
      notifyError(undefined, { title: "No se pudo procesar la CSF", description: getErrorMessage(err), error: err, method: "DIALOG_EDITAR_CLIENTE_CSF" });
    } finally {
      if (id === lecturaActual.current) setParsingCsf(false);
    }
  };

  const puedeGuardar = !parsingCsf && !isSaving && !!form.nombre.trim() && !!form.regimen_fiscal.trim();
  const handleSubmit = async () => {
    if (!puedeGuardar) return;
    await onSave(form);
  };

  const faltanDatosCfdi = !form.regimen_fiscal.trim() || !form.uso_cfdi_default.trim();

  return (
    <FormDialogShell
      open={open}
      onOpenChange={(next) => {
        if (!next) lecturaActual.current += 1;
        onOpenChange(next);
      }}
      icon={UserCog}
      title="Editar cliente"
      description="Modifica los datos generales y fiscales del cliente."
      size="lg"
      busy={isSaving}
      isDirty={parsingCsf || JSON.stringify(form) !== JSON.stringify(original)}
      footer={(
        <>
          <FormDialogCancelarBoton onCancelar={() => onOpenChange(false)} disabled={isSaving} />
          <Button onClick={handleSubmit} disabled={!puedeGuardar} loading={isSaving}>
            {parsingCsf ? "Leyendo constancia…" : isSaving ? "Guardando…" : "Guardar cambios"}
          </Button>
        </>
      )}
    >
      {faltanDatosCfdi && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            Faltan datos fiscales para CFDI 4.0 (régimen fiscal y/o uso CFDI). Sin estos datos no se podrá timbrar facturas a este cliente.
          </AlertDescription>
        </Alert>
      )}

      <FormDialogSection
        title="Actualizar desde CSF (opcional)"
        description="Sube el PDF de la Constancia de Situación Fiscal para rellenar automáticamente los campos. Podrás ajustarlos antes de guardar."
      >
        <div className="md:col-span-2">
          <CsfDropZone parsingCsf={parsingCsf} fileName={csfFileName} onFile={handleCsfFile} />
        </div>
      </FormDialogSection>

      <FormDialogSection title="Datos fiscales" description="Información requerida para facturación SAT.">

        <TextField label="RFC" field="rfc" form={form} setForm={setForm} />
        <TextField label="Código Postal" field="cp" form={form} setForm={setForm} />
        <div>
          <Label htmlFor={`${fiscalId}-regimen`}>Régimen Fiscal SAT<span aria-hidden="true" className="text-destructive ml-0.5">*</span></Label>
          <Select required value={form.regimen_fiscal || undefined} onValueChange={(v) => setForm((p) => ({ ...p, regimen_fiscal: v }))}>
            <SelectTrigger id={`${fiscalId}-regimen`} className="mt-1"><SelectValue placeholder="Selecciona régimen" /></SelectTrigger>
            <SelectContent>
              {REGIMENES_FISCALES_SAT.map((r) => (
                <SelectItem key={r.clave} value={r.clave}>{r.clave} — {r.descripcion}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label htmlFor={`${fiscalId}-cfdi`}>Uso CFDI por defecto</Label>
          <Select value={form.uso_cfdi_default || undefined} onValueChange={(v) => setForm((p) => ({ ...p, uso_cfdi_default: v }))}>
            <SelectTrigger id={`${fiscalId}-cfdi`} className="mt-1"><SelectValue placeholder="Selecciona uso CFDI" /></SelectTrigger>
            <SelectContent>
              {USOS_CFDI_SAT.map((u) => (
                <SelectItem key={u.value} value={u.value}>{u.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </FormDialogSection>

      <FormDialogSection title="Datos generales y contacto">
        <TextField full label="Nombre / Razón Social" field="nombre" form={form} setForm={setForm} required />
        <TextField full label="Dirección" field="direccion" form={form} setForm={setForm} />
        <TextField label="Ciudad" field="ciudad" form={form} setForm={setForm} />
        <TextField label="Estado" field="estado" form={form} setForm={setForm} />
        <TextField label="Contacto" field="contacto" form={form} setForm={setForm} />
        <TextField label="Email" field="email" form={form} setForm={setForm} />
        <TextField label="Teléfono" field="telefono" form={form} setForm={setForm} />
      </FormDialogSection>

      <CondicionesCreditoSection form={form} setForm={setForm} />

      <TipoClienteSection form={form} setForm={setForm} disabled={!canConfigurarAutorizacionCliente} />

      <ComisionClienteSection form={form} setForm={setForm} />

      <AutorizacionClienteSection
        form={form}
        setForm={setForm}
        disabled={!canConfigurarAutorizacionCliente}
      />
    </FormDialogShell>
  );
}
