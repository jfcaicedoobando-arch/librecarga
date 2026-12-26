/**
 * Ola 4 — Modal compartido para agregar un documento al expediente
 * (cliente o proveedor). Usa el shell estándar de modales tipo formulario.
 */
import { useEffect, useRef, useState } from "react";
import { FileUp } from "lucide-react";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { validarVigencia } from "@/features/expediente/domain/expediente";

export interface DocumentoFormValues {
  tipo: string;
  archivo: File;
  fechaDocumento: string | null;
  fechaVencimiento: string | null;
  notas: string;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Catálogo de tipos permitidos para esta entidad. */
  tipos: readonly string[];
  /** Tipos cuya fecha de vigencia es obligatoria. */
  tiposConVencimiento: readonly string[];
  tipoSugerido?: string;
  descripcion: string;
  isPending: boolean;
  onGuardar: (valores: DocumentoFormValues) => void;
}

const FORM_ID = "form-subir-doc-expediente";
const MAX_MB = 15;
const MAX_BYTES = MAX_MB * 1024 * 1024;
const ARCHIVO_GRANDE = `El archivo supera los ${MAX_MB} MB permitidos.`;

export function SubirDocumentoDialog({
  open, onOpenChange, tipos, tiposConVencimiento, tipoSugerido,
  descripcion, isPending, onGuardar,
}: Props) {
  const [tipo, setTipo] = useState(tipoSugerido ?? "");
  const [archivo, setArchivo] = useState<File | null>(null);
  const [fechaDocumento, setFechaDocumento] = useState("");
  const [fechaVencimiento, setFechaVencimiento] = useState("");
  const [notas, setNotas] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [errorArchivo, setErrorArchivo] = useState<string | null>(null);
  const [fechaDocInvalida, setFechaDocInvalida] = useState(false);
  const [fechaVenceInvalida, setFechaVenceInvalida] = useState(false);
  const hayFechaInvalida = fechaDocInvalida || fechaVenceInvalida;
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Ola 12 · R3FE-06: el diálogo NO se desmonta entre aperturas — sin esto el
  // tipo sugerido sólo aplicaba en el primer montaje.
  const tipoInicial = tipoSugerido ?? "";
  useEffect(() => {
    setTipo(tipoInicial);
    if (!open) {
      setArchivo(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setFechaDocumento("");
      setFechaVencimiento("");
      setNotas("");
      setError(null);
      setErrorArchivo(null);
      setFechaDocInvalida(false);
      setFechaVenceInvalida(false);
    }
  }, [open, tipoInicial]);

  const seleccionarArchivo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const seleccionado = e.currentTarget.files?.[0] ?? null;
    if (seleccionado && seleccionado.size > MAX_BYTES) {
      e.currentTarget.value = "";
      setArchivo(null);
      setErrorArchivo(ARCHIVO_GRANDE);
      return;
    }
    setArchivo(seleccionado);
    setErrorArchivo(null);
  };

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isPending || !tipo || hayFechaInvalida) return;
    if (!archivo) {
      setErrorArchivo(errorArchivo ?? "Selecciona un archivo (PDF, XML o imagen).");
      fileInputRef.current?.focus();
      return;
    }
    if (archivo.size > MAX_BYTES) {
      setErrorArchivo(ARCHIVO_GRANDE);
      fileInputRef.current?.focus();
      return;
    }
    const errorVigencia = validarVigencia(
      tipo, fechaDocumento || null, fechaVencimiento || null, tiposConVencimiento,
    );
    if (errorVigencia) { setError(errorVigencia); return; }
    setError(null);
    onGuardar({
      tipo, archivo, fechaDocumento: fechaDocumento || null, fechaVencimiento: fechaVencimiento || null, notas,
    });
  };

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      isDirty={Boolean(archivo || fechaDocumento || fechaVencimiento || notas || tipo !== tipoInicial)}
      busy={isPending}
      icon={FileUp}
      title="Agregar documento al expediente"
      description={descripcion}
      size="lg"
      formId={FORM_ID}
      onSubmit={onSubmit}
      footer={
        <>
          <FormDialogCancelarBoton onCancelar={() => onOpenChange(false)} disabled={isPending} />
          <Button type="submit" form={FORM_ID} loading={isPending} disabled={!tipo || hayFechaInvalida}>
            Guardar documento
          </Button>
        </>
      }
    >
      <FormDialogSection title="Documento">
        <div className="space-y-2">
          <Label htmlFor="doc-tipo">Tipo de documento</Label>
          <Select required value={tipo} disabled={isPending} onValueChange={(nuevoTipo) => { setTipo(nuevoTipo); setError(null); }}>
            <SelectTrigger id="doc-tipo" className="min-h-10" aria-required="true"><SelectValue placeholder="Selecciona el tipo de documento" /></SelectTrigger>
            <SelectContent>{tipos.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="doc-archivo">Archivo</Label>
          <Input
            ref={fileInputRef} id="doc-archivo" type="file" accept=".pdf,.xml,.jpg,.jpeg,.png,.webp" disabled={isPending}
            className="min-h-10 cursor-pointer file:mr-3 file:font-medium" aria-invalid={!!errorArchivo}
            aria-describedby={errorArchivo ? "doc-archivo-ayuda doc-archivo-error" : "doc-archivo-ayuda"}
            onChange={seleccionarArchivo}
          />
          <p id="doc-archivo-ayuda" className="text-label text-muted-foreground">
            {archivo ? `${archivo.name} (${Math.max(1, Math.round(archivo.size / 1024))} KB)` : `PDF, XML o imagen, hasta ${MAX_MB} MB.`}
          </p>
          {errorArchivo && <p id="doc-archivo-error" role="alert" className="text-body-sm text-destructive">{errorArchivo}</p>}
        </div>
      </FormDialogSection>

      <FormDialogSection
        title="Vigencia"
        description="Las opiniones de cumplimiento y las cartas bancarias caducan; captura su vigencia para recibir avisos."
      >
        <div className="space-y-2">
          <Label htmlFor="doc-fecha">Fecha del documento</Label>
          <DatePickerMx id="doc-fecha" value={fechaDocumento} disabled={isPending}
            onChange={(fecha) => { setFechaDocumento(fecha); setError(null); }}
            max={fechaVencimiento || undefined} onInvalidChange={setFechaDocInvalida}
            aria-label="Fecha del documento" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="doc-vence">
            Vigente hasta {tiposConVencimiento.includes(tipo) ? "(obligatoria)" : "(opcional)"}
          </Label>
          <DatePickerMx id="doc-vence" value={fechaVencimiento} errorText={error} disabled={isPending}
            onChange={(fecha) => { setFechaVencimiento(fecha); setError(null); }}
            min={fechaDocumento || undefined} onInvalidChange={setFechaVenceInvalida}
            aria-label="Vigente hasta" />
        </div>
      </FormDialogSection>

      <FormDialogSection title="Notas" cols={1}>
        <div className="space-y-2">
          <Label htmlFor="doc-notas">Notas (opcional)</Label>
          <Textarea id="doc-notas" value={notas} disabled={isPending} onChange={(e) => setNotas(e.target.value)}
            placeholder="Referencia interna, quién lo envió, etc." rows={3} />
        </div>
      </FormDialogSection>
    </FormDialogShell>
  );
}
