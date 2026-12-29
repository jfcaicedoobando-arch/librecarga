import SearchInput from "@/components/shared/SearchInput";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { etiquetaEstado } from "../domain/evidencia";

const TODOS = "__todos__";
const ESTADOS = ["Pendiente", "Propuesta", "Aclaración", "Parcial", "Vinculada", "Histórica", "Revisar baja"];

export function FiltrosEvidencia({ id, estado, cambiarEstado, busqueda, buscar }: {
  id: string;
  estado: string;
  cambiarEstado: (valor: string) => void;
  busqueda: string;
  buscar: (valor: string) => void;
}) {
  return (
    <>
      <div className="w-full space-y-1 sm:w-48">
        <Label htmlFor={id}>Estado</Label>
        <Select value={estado || TODOS} onValueChange={(valor) => cambiarEstado(valor === TODOS ? "" : valor)}>
          <SelectTrigger id={id}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={TODOS}>Todos</SelectItem>
            {ESTADOS.map((x) => <SelectItem key={x} value={x}>{etiquetaEstado(x)}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="w-full min-w-0 space-y-1 sm:w-80">
        <Label htmlFor={`${id}-buscar`}>Buscar en el estado bancario</Label>
        <SearchInput id={`${id}-buscar`} value={busqueda} onChange={buscar} placeholder="Referencia, concepto o importe" />
      </div>
    </>
  );
}
