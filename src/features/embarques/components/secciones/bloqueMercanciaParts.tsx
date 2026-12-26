import { Upload, FileText, CheckCircle2, AlertTriangle } from "lucide-react";
import { useFormContext } from "react-hook-form";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { EmbarqueFormValues } from "@/features/embarques/hooks";

export function FieldError({ msg }: { msg?: string }) {
  if (!msg) return null;
  return <p role="alert" className="text-body-sm text-destructive">{msg}</p>;
}

interface MsdsProps {
  onMsdsUpload: (file: File) => void;
}

export function MsdsUploadSection({ onMsdsUpload }: MsdsProps) {
  const { watch } = useFormContext<EmbarqueFormValues>();
  const msdsArchivo = watch("msdsArchivo");
  const subiendoMsds = watch("subiendoMsds");
  const msdsNombreArchivo = msdsArchivo ? msdsArchivo.split("/").pop() : null;

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const archivo = e.target.files?.[0];
    if (archivo) onMsdsUpload(archivo);
    e.target.value = "";
  }

  function openPicker() {
    document.getElementById("msds-file-input")?.click();
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor="msds-file-input">Hoja de Seguridad (MSDS)</Label>
        {msdsNombreArchivo ? (
          <Badge variant="success" className="gap-1">
            <CheckCircle2 className="size-3" /> Adjunta
          </Badge>
        ) : (
          <Badge variant="warning" className="gap-1">
            <AlertTriangle className="size-3" /> Requerida · carga peligrosa
          </Badge>
        )}
      </div>
      {msdsNombreArchivo ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted/30 px-3 py-2 text-body text-foreground">
          <FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{msdsNombreArchivo}</span>
          <Button type="button" variant="outline" size="sm" className="min-h-11 md:min-h-9" disabled={subiendoMsds} onClick={openPicker}>
            Cambiar
          </Button>
        </div>
      ) : (
        <Button type="button" variant="outline" className="min-h-10 w-full" loading={subiendoMsds} disabled={subiendoMsds} onClick={openPicker}>
          {!subiendoMsds && <Upload className="h-4 w-4 mr-2" aria-hidden />}
          {subiendoMsds ? "Subiendo…" : "Adjuntar MSDS (PDF recomendado: MSDS-*.pdf)"}
        </Button>
      )}
      <p id="msds-ayuda" className="text-label text-muted-foreground">
        Obligatoria para mercancía peligrosa (recomendado <code className="font-mono">MSDS-*.pdf</code>).
      </p>
      <input
        id="msds-file-input"
        type="file"
        accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
        aria-describedby="msds-ayuda"
        className="hidden"
        onChange={handleChange}
      />
    </div>
  );
}
