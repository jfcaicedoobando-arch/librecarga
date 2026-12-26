import { useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { usePuertos } from "@/features/catalogos/hooks";

interface PortSelectProps {
  value: string;
  /**
   * Etapa 3: además del texto visible se emite el ID del puerto de catálogo
   * seleccionado (`null` cuando el usuario escribió texto libre). El segundo
   * argumento es opcional para los consumidores que sólo necesitan el texto.
   */
  onValueChange: (value: string, puertoId: string | null) => void;
  placeholder?: string;
  className?: string;
  "aria-invalid"?: boolean | undefined;
  /** Etapa 5: accesibilidad e integración con Label/errores del formulario. */
  id?: string;
  "aria-describedby"?: string | undefined;
  disabled?: boolean;
  /** Etapa 5: puerto ya usado en el otro extremo de la ruta; no se lista. */
  excludeId?: string | null;
}


function formatPort(port: { code: string; name: string; country: string }) {
  return `${port.name}, ${port.country} (${port.code})`;
}

export default function PortSelect({
  value,
  onValueChange,
  placeholder = "Seleccionar puerto",
  className,
  "aria-invalid": ariaInvalid,
  id,
  "aria-describedby": ariaDescribedBy,
  disabled,
  excludeId,
}: PortSelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const { data: todos = [] } = usePuertos();
  const ports = excludeId ? todos.filter((p) => p.id !== excludeId) : todos;

  return (
    <Popover open={open} onOpenChange={(next) => { setOpen(next); if (!next) setSearch(""); }}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          id={id}
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-invalid={ariaInvalid}
          aria-describedby={ariaDescribedBy}
          disabled={disabled}
          className={cn("h-11 md:h-10 w-full justify-between font-normal", className)}
        >

          {value ? <span className="truncate">{value}</span> : <span className="truncate text-muted-foreground">{placeholder}</span>}
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-[280px] max-w-[92vw] p-0" align="start">
        <Command>
          <CommandInput
            aria-label="Buscar puerto, país o código UN/LOCODE"
            placeholder="Buscar puerto, país o código UN/LOCODE…"
            value={search}
            onValueChange={setSearch}
          />
          <CommandList>
            <CommandEmpty className="p-2 text-body-sm text-muted-foreground">
              {search.trim() ? (
                <button
                  type="button"
                  className="min-h-11 md:min-h-9 w-full rounded px-2.5 py-2 text-left text-foreground hover:bg-muted/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  onClick={() => { onValueChange(search.trim(), null); setSearch(""); setOpen(false); }}
                >
                  Usar texto libre: "<span className="font-medium">{search.trim()}</span>"
                </button>
              ) : (
                "No se encontró el puerto."
              )}
            </CommandEmpty>
            <CommandGroup>
              {ports.map(port => {
                const display = formatPort(port);
                return (
                  <CommandItem
                    key={port.id}
                    value={`${port.name} ${port.country} ${port.code}`}
                    onSelect={() => { onValueChange(display, port.id); setSearch(""); setOpen(false); }}
                  >
                    <Check className={cn("mr-2 h-4 w-4 shrink-0", value === display ? "opacity-100" : "opacity-0")} />
                    <span className="truncate flex-1">{port.name}, {port.country}</span>{" "}
                    <span className="ml-2 font-mono text-label text-muted-foreground shrink-0">({port.code})</span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
