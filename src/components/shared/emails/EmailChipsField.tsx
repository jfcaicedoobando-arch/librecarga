/**
 * EmailChipsField — Campo tipo etiquetas (chips) para captura de correos.
 *
 * Homologa la interacción de "Para" y "CC" en el modal de envío de documentos.
 * - Enter, coma, punto y coma y salir del campo confirman el chip.
 * - Backspace en input vacío elimina el último chip editable.
 * - Pegado (paste) auto-divide por comas/espacios/saltos.
 * - Chips inválidos se resaltan en `destructive`.
 * - `lockedChips` son chips no removibles (p.ej. usuario logueado en CC).
 *
 * El componente NO gestiona duplicados; el caller decide cómo tratar
 * `value` (por ejemplo, dedupear case-insensitive).
 */
import { useRef, useState, type KeyboardEvent, type ClipboardEvent } from "react";
import { Lock, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Hint } from "@/components/shared/Hint";

const SPLIT_RE = /[,;\s]+/;

export interface EmailChip {
  email: string;
  /** Etiqueta corta a mostrar antes del correo (nombre o tipo). */
  label?: string;
  /** Badge secundario, p.ej. "principal", "facturación". */
  tag?: string;
  /** Marcado si el chip es inválido (email malformado). */
  invalid?: boolean;
}

export interface LockedChip {
  email: string;
  label?: string;
  tooltip?: string;
}

interface Props {
  id?: string;
  chips: EmailChip[];
  lockedChips?: LockedChip[];
  onAdd: (email: string) => void;
  onRemove: (email: string) => void;
  placeholder?: string;
  ariaLabel?: string;
}

export function EmailChipsField({
  id,
  chips,
  lockedChips = [],
  onAdd,
  onRemove,
  placeholder = "escribe un correo y presiona Enter…",
  ariaLabel,
}: Props) {
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const commit = (raw: string) => {
    const parts = raw.split(SPLIT_RE).map((p) => p.trim()).filter(Boolean);
    for (const p of parts) onAdd(p);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === "," || e.key === ";") {
      if (value.trim()) {
        e.preventDefault();
        commit(value);
        setValue("");
      }
    } else if (e.key === "Backspace" && value === "" && chips.length > 0) {
      e.preventDefault();
      const last = chips[chips.length - 1];
      onRemove(last.email);
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text");
    if (SPLIT_RE.test(text)) {
      e.preventDefault();
      commit(text);
      setValue("");
    }
  };

  const handleBlur = () => {
    if (value.trim()) {
      commit(value);
      setValue("");
    }
  };

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn(
        "flex flex-wrap items-center gap-1.5 rounded-md border bg-background px-2 py-1.5 text-base md:text-body transition-colors",
        "min-h-11 md:min-h-10 cursor-text border-input focus-within:ring-2 focus-within:ring-ring focus-within:border-ring",
      )}
      onClick={() => inputRef.current?.focus()}
    >
      {lockedChips.map((c) => (
        <Hint key={`locked-${c.email}`} label={c.tooltip ?? c.email}>
          <Badge
            variant="secondary"
            className="gap-1 pl-1.5 pr-2 font-normal"
            data-testid="envio-chip-locked"
            data-locked="true"
          >
            <Lock className="h-3 w-3 opacity-60" aria-hidden />
            <span className="truncate max-w-[220px]">{c.label ?? c.email}</span>
          </Badge>
        </Hint>
      ))}

      {chips.map((c) => (
        <Hint key={c.email} label={c.email}>
        <Badge
          variant={c.invalid ? "destructive" : "secondary"}
          className="gap-1 pl-2 pr-1 font-normal"
          data-testid="envio-chip"
          data-email={c.email}
        >
          <span className="truncate max-w-[220px]">
            {c.label ? (
              <>
                <span className="font-medium">{c.label}</span>{" "}
                <span className="opacity-70">&lt;{c.email}&gt;</span>
              </>
            ) : (
              c.email
            )}
          </span>
          {c.tag && (
            <span className={cn(
              "rounded px-1 text-overline",
              c.invalid ? "bg-background/90 text-destructive" : "bg-background/60",
            )}>
              {c.tag}
            </span>
          )}
          <button
            type="button"
            aria-label={`Quitar ${c.email}`}
            onClick={(e) => {
              e.stopPropagation();
              onRemove(c.email);
            }}
            className={cn(
              "inline-flex min-h-11 min-w-11 -my-2 -mr-1 items-center justify-center rounded md:m-0 md:min-h-6 md:min-w-6 md:p-0.5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
              c.invalid ? "hover:bg-destructive-foreground/20 hover:text-destructive-foreground" : "hover:bg-destructive/10 hover:text-destructive",
            )}
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        </Badge>
        </Hint>
      ))}

      <input
        ref={inputRef}
        id={id}
        aria-label={id ? undefined : ariaLabel}
        type="email"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onBlur={handleBlur}
        spellCheck={false}
        autoComplete="off"
        placeholder={chips.length === 0 && lockedChips.length === 0 ? placeholder : ""}
        className="flex-1 min-w-[160px] bg-transparent outline-hidden placeholder:text-muted-foreground"
      />
    </div>
  );
}
