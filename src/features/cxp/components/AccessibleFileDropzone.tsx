/**
 * Zona de carga de archivos accesible por teclado (`<button>` real + `<input>`
 * asociado + texto de ayuda vía `aria-describedby` + `aria-busy`).
 */
import { useId, useRef, type ReactNode } from "react";
import { Upload, FileText, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/formatters";
import { cn } from "@/lib/utils";

interface Props {
  file: File | null;
  onFile: (f: File | null) => void;
  accept: string;
  prompt: ReactNode;
  helpText: string;
  selectLabel: string;
  clearLabel: string;
  disabled?: boolean;
  busy?: boolean;
  resetInputOnChange?: boolean;
}

export function AccessibleFileDropzone({
  file,
  onFile,
  accept,
  prompt,
  helpText,
  selectLabel,
  clearLabel,
  disabled = false,
  busy = false,
  resetInputOnChange = false,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const hintId = useId();

  return (
    <div
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (!disabled) onFile(e.dataTransfer.files?.[0] ?? null);
      }}
      aria-busy={busy || undefined}
      className={cn(
        "rounded-md border-2 border-dashed transition-colors",
        file ? "border-primary/40 bg-primary/5 px-4 py-5" : "border-muted-foreground/30 hover:border-muted-foreground/60",
      )}
    >
      <input
        id={inputId}
        ref={inputRef}
        type="file"
        accept={accept}
        disabled={disabled}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={(e) => {
          const picked = e.target.files?.[0] ?? null;
          if (resetInputOnChange) {
            e.target.value = "";
            if (picked) onFile(picked);
          } else {
            onFile(picked);
          }
        }}
      />
      {file ? (
        <div className="flex flex-wrap items-center justify-center gap-2 text-body">
          <button
            type="button"
            disabled={disabled}
            aria-label={`${selectLabel}: ${file.name}`}
            aria-describedby={hintId}
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-sm px-1.5 py-0.5 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            <FileText className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
            <span className="font-medium">{file.name}</span>
            <span className="text-muted-foreground">({formatNumber(file.size / 1024, { decimals: 1 })} KB)</span>
          </button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={disabled}
            aria-label={clearLabel}
            onClick={() => onFile(null)}
            className="h-8 w-8 text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
          <span id={hintId} className="sr-only">{helpText}</span>
        </div>
      ) : (
        <button
          type="button"
          disabled={disabled}
          aria-label={selectLabel}
          aria-describedby={hintId}
          onClick={() => inputRef.current?.click()}
          className="flex w-full flex-col items-center gap-1 rounded-md px-4 py-5 text-center text-body text-muted-foreground cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Upload className="h-5 w-5" aria-hidden="true" />
          <span>{prompt}</span>
          <span id={hintId} className="text-body-sm">{helpText}</span>
        </button>
      )}
    </div>
  );
}
