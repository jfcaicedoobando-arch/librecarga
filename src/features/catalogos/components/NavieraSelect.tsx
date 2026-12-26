/**
 * NavieraSelect — combobox de navieras del catálogo compartido (Q-13).
 * Empty-state accionable: si no hay navieras activas, ofrece la CTA
 * "Crear naviera" en vez de un select vacío sin salida.
 */
import { useState } from "react";
import { Check, ChevronsUpDown, Plus, Ship } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { useNavieras } from "@/features/catalogos/hooks/useNavieras";
import { NavieraFormDialog } from "./NavieraFormDialog";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { usePermissions } from "@/hooks/shared";

interface Props {
  value: string | null;
  onSelect: (naviera: { id: string; name: string }) => void;
  placeholder?: string;
  disabled?: boolean;
}

export function NavieraSelect({ value, onSelect, placeholder = "Selecciona naviera", disabled }: Props) {
  const { data: navieras = [], isLoading } = useNavieras();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [creando, setCreando] = useState(false);
  // Catálogo global: sólo el admin de plataforma puede dar altas (RLS de navieras).
  const { isSuperAdmin } = usePermissions();

  const seleccionada = value ? navieras.find((n) => n.id === value) : undefined;
  const vacio = !isLoading && navieras.length === 0;

  return (
    <>
      <Popover open={open} onOpenChange={(next) => { setOpen(next); if (!next) setSearch(""); }}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-label={seleccionada ? `Naviera: ${seleccionada.name}` : placeholder}
            disabled={disabled || isLoading}
            className={cn("h-11 md:h-10 w-full justify-between font-normal", !seleccionada && "text-muted-foreground")}
          >
            <span className="truncate">{seleccionada?.name ?? placeholder}</span>
            <ChevronsUpDown className="h-4 w-4 opacity-50 shrink-0" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-[260px] max-w-[92vw] p-0" align="start">
          <Command>
            {!vacio && <CommandInput aria-label="Buscar naviera o código" placeholder="Buscar naviera o código…" value={search} onValueChange={setSearch} />}
            <CommandList>
              {vacio ? (
                <div data-testid="naviera-select-empty">
                  <EmptyStateInline
                    icon={Ship}
                    message="No hay navieras activas en el catálogo."
                    density="compact"
                  />
                  {isSuperAdmin && <div className="px-3 pb-3">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="min-h-11 md:min-h-9 w-full justify-start"
                      onClick={() => { setOpen(false); setCreando(true); }}
                    >
                      <Plus className="h-3.5 w-3.5 mr-1.5" /> Crear naviera
                    </Button>
                  </div>}
                </div>
              ) : (
                <>
                  <CommandEmpty className="p-3 text-body-sm text-muted-foreground">Sin coincidencias.</CommandEmpty>
                  <CommandGroup>
                    {navieras.map((n) => (
                      <CommandItem
                        key={n.id}
                        value={`${n.name} ${n.code ?? ""}`}
                        onSelect={() => { onSelect(n); setSearch(""); setOpen(false); }}
                      >
                        <Check className={cn("mr-2 h-4 w-4 shrink-0", seleccionada?.id === n.id ? "opacity-100" : "opacity-0")} />
                        <span className="truncate flex-1">{n.name}</span>
                        {n.code && <span className="ml-2 font-mono text-label text-muted-foreground shrink-0">{n.code}</span>}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                  {isSuperAdmin && <div className="border-t p-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="min-h-11 md:min-h-9 w-full justify-start text-label"
                      onClick={() => { setOpen(false); setCreando(true); }}
                    >
                      <Plus className="h-3.5 w-3.5 mr-1.5" /> Crear naviera
                    </Button>
                  </div>}
                </>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {isSuperAdmin && <NavieraFormDialog
        open={creando}
        onOpenChange={setCreando}
        nombreInicial={search.trim() || undefined}
        onGuardado={(n) => { if (n.id) onSelect({ id: n.id, name: n.name }); }}
      />}
    </>
  );
}
