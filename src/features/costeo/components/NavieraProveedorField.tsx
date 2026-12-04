import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ProveedorOpcion } from "@/features/costeo/services/agentes";
import { NavieraProveedorAlerta } from "@/features/costeo/components/NavieraProveedorAlerta";

interface Props {
  proveedorFijo?: { id: string; nombre: string };
  proveedores: ProveedorOpcion[];
  value: string;
  faltaProveedor: boolean;
  onChange: (id: string) => void;
}

export function NavieraProveedorField({ proveedorFijo, proveedores, value, faltaProveedor, onChange }: Props) {
  if (proveedorFijo) {
    return (
      <div>
        <Label htmlFor="nav-proveedor-fijo">Proveedor vinculado</Label>
        <Input id="nav-proveedor-fijo" value={proveedorFijo.nombre} readOnly disabled />
      </div>
    );
  }
  if (proveedores.length === 0) return <NavieraProveedorAlerta />;
  return (
    <div>
      <Label htmlFor="nav-proveedor">Proveedor vinculado *</Label>
      <Select value={value} onValueChange={(v) => { if (v) onChange(v); }}>
        <SelectTrigger id="nav-proveedor" aria-invalid={faltaProveedor || undefined}>
          <SelectValue placeholder="Selecciona proveedor tipo 'Naviera'" />
        </SelectTrigger>
        <SelectContent>
          {proveedores.map((p) => <SelectItem key={p.id} value={p.id}>{p.nombre}</SelectItem>)}
        </SelectContent>
      </Select>
      {faltaProveedor && (
        <p role="alert" className="mt-1 text-body-sm text-destructive">Selecciona un proveedor tipo Naviera.</p>
      )}
    </div>
  );
}
