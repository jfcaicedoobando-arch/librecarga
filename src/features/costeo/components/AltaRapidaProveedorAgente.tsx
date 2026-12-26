/**
 * Alta rápida inline de proveedor tipo "Agente de Carga" desde Nuevo agente.
 * Extraído para mantener CosteoAgenteFormDialog bajo 200 líneas (Power of 10).
 */
import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useAltaRapidaProveedorAgente } from "@/features/costeo/hooks/useAltaRapidaProveedorAgente";

interface Props {
  onCreado: (proveedor: { id: string; nombre: string; pais: string | null }) => void;
}

export function AltaRapidaProveedorAgente({ onCreado }: Props) {
  const [abierto, setAbierto] = useState(false);
  const [nombre, setNombre] = useState("");
  const [pais, setPais] = useState("");
  const [origen, setOrigen] = useState<"Extranjero" | "Nacional">("Extranjero");

  const crear = useAltaRapidaProveedorAgente({
    onSuccess: (prov) => {
      onCreado(prov);
      setNombre("");
      setPais("");
      setOrigen("Extranjero");
      setAbierto(false);
    },
  });

  if (!abierto) {
    return (
      <Button
        type="button"
        variant="link"
        size="sm"
        className="h-auto p-0 text-body-sm"
        onClick={() => setAbierto(true)}
      >
        <Plus className="size-3.5 mr-1" />
        Alta rápida de proveedor
      </Button>
    );
  }

  return (
    <div className="mt-2 rounded-md border bg-muted/30 p-3 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-body-sm font-medium">Nuevo proveedor (Agente de Carga)</span>
        <Button type="button" variant="ghost" size="sm" className="min-h-11 px-2 text-body-sm md:h-6 md:min-h-0" onClick={() => setAbierto(false)}>
          Cancelar
        </Button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div className="sm:col-span-2">
          <Label htmlFor="alta-rapida-prov-nombre" className="text-body-sm">Nombre *</Label>
          <Input
            id="alta-rapida-prov-nombre"
            value={nombre}
            placeholder="Ej. Global Freight Forwarder"
            onChange={(e) => setNombre(e.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="alta-rapida-prov-origen" className="text-body-sm">Origen</Label>
          <Select value={origen} onValueChange={(v) => setOrigen(v as "Extranjero" | "Nacional")}>
            <SelectTrigger id="alta-rapida-prov-origen">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Extranjero">Extranjero</SelectItem>
              <SelectItem value="Nacional">Nacional</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <Label htmlFor="alta-rapida-prov-pais" className="text-body-sm">País</Label>
          <Input
            id="alta-rapida-prov-pais"
            value={pais}
            placeholder="Ej. China, USA, México"
            onChange={(e) => setPais(e.target.value)}
          />
        </div>
        <Button
          type="button"
          size="sm"
          disabled={nombre.trim().length < 2 || crear.isPending}
          loading={crear.isPending}
          onClick={() => crear.mutate({ nombre, pais, origen })}
        >
          Crear proveedor
        </Button>
      </div>
    </div>
  );
}
