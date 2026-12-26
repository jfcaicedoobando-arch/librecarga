import { useState } from "react";
import { Check, ChevronsUpDown, X, Package } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { cn } from "@/lib/utils";
import type { CotizacionRow } from "@/features/cotizacion/hooks";
import type { ExpedienteCliente } from "@/features/embarques/hooks";
import { DesvincularCotizacionDialog, type DesvincularOpcion } from "@/features/embarques/components/DesvincularCotizacionDialog";

interface Props {
  cotizacionesAceptadas: CotizacionRow[];
  cotizacionVinculada?: CotizacionRow | null;
  onVincularCotizacion?: (cot: CotizacionRow) => void;
  onDesvincularCotizacion?: (opcion?: DesvincularOpcion) => void;
  clienteId: string;
  expedientesCliente: ExpedienteCliente[];
  modoExpediente?: 'nuevo' | 'existente';
  onModoExpedienteChange?: (modo: 'nuevo' | 'existente') => void;
  expedienteSeleccionado?: ExpedienteCliente | null;
  onSeleccionarExpediente?: (exp: ExpedienteCliente) => void;
  sinExpedientes?: boolean;
  requiereCotizacion?: boolean;
  /** Cuando es false, se oculta el bloque de expediente (crear/asociar). Default: true. */
  permiteExpediente?: boolean;
}

export function BloqueVinculacion({
  cotizacionesAceptadas, cotizacionVinculada, onVincularCotizacion, onDesvincularCotizacion,
  clienteId, expedientesCliente, sinExpedientes, modoExpediente, onModoExpedienteChange,
  expedienteSeleccionado, onSeleccionarExpediente,
  requiereCotizacion: _requiereCotizacion = true, permiteExpediente = true,
}: Props) {
  const [comboboxOpen, setComboboxOpen] = useState(false);
  const [expedienteComboOpen, setExpedienteComboOpen] = useState(false);
  const [desvincularOpen, setDesvincularOpen] = useState(false);
  const tieneExpedientes = expedientesCliente.length > 0;

  return (
    <>
      <div className="space-y-2">
        <Label className={!cotizacionVinculada ? "text-destructive" : undefined}>
          Cotización de origen (obligatorio)
        </Label>

        {cotizacionVinculada ? (
          <div className="flex items-center gap-2">
            <Badge variant="success" className="px-3 py-1.5 text-body inline-flex items-center gap-1.5">
              <Check className="h-3.5 w-3.5" aria-hidden /> Vinculada a <span className="font-mono">{cotizacionVinculada.folio}</span> — {cotizacionVinculada.cliente_nombre}
            </Badge>
            {Boolean(onDesvincularCotizacion) && (
              <Button type="button" variant="ghost" size="icon" className="min-h-11 min-w-11 md:h-7 md:w-7 md:min-h-0 md:min-w-0" onClick={() => setDesvincularOpen(true)} aria-label="Desvincular cotización">
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
        ) : (
          <Popover open={comboboxOpen} onOpenChange={setComboboxOpen}>
            <PopoverTrigger asChild>
              <Button variant="outline" role="combobox" aria-expanded={comboboxOpen} className="w-full justify-between font-normal text-muted-foreground">
                Buscar cotización aceptada…
                <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
              <Command>
                <CommandInput placeholder="Buscar por folio o cliente…" />
                <CommandList>
                  <CommandEmpty>No se encontraron cotizaciones aceptadas. Revisa la búsqueda o consulta al responsable comercial en Cotizaciones.</CommandEmpty>
                  <CommandGroup>
                    {cotizacionesAceptadas.map((cot) => (
                      <CommandItem
                        key={cot.id}
                        value={`${cot.folio} ${cot.cliente_nombre}`}
                        onSelect={() => {
                          onVincularCotizacion?.(cot);
                          setComboboxOpen(false);
                        }}
                      >
                        <Check className={cn("mr-2 h-4 w-4", "opacity-0")} />
                        <span className="truncate">
                          <span className="font-mono">{cot.folio}</span> — {cot.cliente_nombre} ({cot.origen} → {cot.destino})
                        </span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
        )}
      </div>

      {permiteExpediente && sinExpedientes && (
        <p className="text-body-sm text-muted-foreground">El cliente aún no tiene expedientes. Se generará uno nuevo para este embarque.</p>
      )}
      {permiteExpediente && clienteId && tieneExpedientes && (
        <div className="space-y-3 p-4 border rounded-lg bg-muted/30">
          <Label className="text-body font-medium">Expediente</Label>
          <RadioGroup
            value={modoExpediente}
            onValueChange={(v) => onModoExpedienteChange?.(v as 'nuevo' | 'existente')}
            className="flex gap-6"
          >
            <div className="flex items-center space-x-2">
              <RadioGroupItem value="nuevo" id="exp-nuevo" />
              <Label htmlFor="exp-nuevo" className="font-normal cursor-pointer">Crear nuevo expediente</Label>
            </div>
            <div className="flex items-center space-x-2">
              <RadioGroupItem value="existente" id="exp-existente" />
              <Label htmlFor="exp-existente" className="font-normal cursor-pointer">Asociar a expediente existente</Label>
            </div>
          </RadioGroup>

          {modoExpediente === 'existente' && (
            <div className="space-y-2">
              {expedienteSeleccionado ? (
                <div className="flex items-center gap-2">
                  <Badge variant="info" className="px-3 py-1.5 text-body inline-flex items-center gap-1.5">
                    <Package className="h-3.5 w-3.5" aria-hidden /> <span className="font-mono">{expedienteSeleccionado.expediente}</span>
                    {expedienteSeleccionado.bl_master && <>{" | BL: "}<span className="font-mono">{expedienteSeleccionado.bl_master}</span></>}
                    {` (${expedienteSeleccionado.total_embarques} embarque${expedienteSeleccionado.total_embarques > 1 ? 's' : ''})`}
                  </Badge>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="min-h-11 min-w-11 md:h-7 md:w-7 md:min-h-0 md:min-w-0"
                    onClick={() => onModoExpedienteChange?.('nuevo')}
                    aria-label="Quitar expediente vinculado"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ) : (
                <Popover open={expedienteComboOpen} onOpenChange={setExpedienteComboOpen}>
                  <PopoverTrigger asChild>
                    <Button variant="outline" role="combobox" aria-expanded={expedienteComboOpen} className="w-full justify-between font-normal text-muted-foreground">
                      Buscar expediente…
                      <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
                    <Command>
                      <CommandInput placeholder="Buscar por expediente o BL…" />
                      <CommandList>
                        <CommandEmpty>Ningún expediente coincide con la búsqueda</CommandEmpty>
                        <CommandGroup>
                          {expedientesCliente.map(exp => (
                            <CommandItem
                              key={exp.expediente}
                              value={`${exp.expediente} ${exp.bl_master || ''}`}
                              onSelect={() => {
                                onSeleccionarExpediente?.(exp);
                                setExpedienteComboOpen(false);
                              }}
                            >
                              <span className="truncate">
                                <span className="font-mono">{exp.expediente}</span>
                                {exp.bl_master && <>{" | BL: "}<span className="font-mono">{exp.bl_master}</span></>}
                                <span className="text-muted-foreground ml-1">
                                  ({exp.total_embarques} emb.)
                                </span>
                              </span>
                            </CommandItem>
                          ))}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
              )}
            </div>
          )}
        </div>
      )}

      <DesvincularCotizacionDialog
        open={desvincularOpen}
        onOpenChange={setDesvincularOpen}
        cotizacionFolio={cotizacionVinculada?.folio}
        onConfirm={(opcion) => {
          setDesvincularOpen(false);
          onDesvincularCotizacion?.(opcion);
        }}
      />
    </>
  );
}
