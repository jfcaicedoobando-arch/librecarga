import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/shared/FormField";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";
import { useAllPuertos, useAdminPuertos } from "@/features/catalogos/hooks";
import { CatalogListPanel } from "./CatalogListPanel";
import DoubleConfirmDeleteDialog from "@/components/shared/DoubleConfirmDeleteDialog";
import { useAuth } from "@/lib/contexts/AuthContext";
import { puedeDarAltaCatalogo } from "../domain/permisosCatalogo";
import type { Puerto } from "@/features/catalogos/services";

export default function TabPuertos() {
  const query = useAllPuertos();
  const { agregarPuerto, toggleActivo, eliminarPuerto } = useAdminPuertos();
  const puedeCrear = puedeDarAltaCatalogo(useAuth().effectiveRole);
  const [nuevoCode, setNuevoCode] = useState("");
  const [nuevoName, setNuevoName] = useState("");
  const [nuevoCountry, setNuevoCountry] = useState("");
  // UX-01/UIA-05: eliminar exige confirmación de doble paso y sólo se ofrece
  // a quien puede administrar el tenant.
  const [puertoAEliminar, setPuertoAEliminar] = useState<Puerto | null>(null);

  const handleAgregarPuerto = () => {
    if (!nuevoCode.trim() || !nuevoName.trim() || !nuevoCountry.trim()) return;
    agregarPuerto.mutate(
      { code: nuevoCode.trim().toUpperCase(), name: nuevoName.trim(), country: nuevoCountry.trim() },
      { onSuccess: () => { setNuevoCode(""); setNuevoName(""); setNuevoCountry(""); } }
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Catálogo de Puertos</CardTitle>
        <CardDescription>Catálogo compartido. Enciende o apaga los puertos que quieres ver en tu empresa; no afecta a otras empresas.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {puedeCrear && (
        <div className="flex flex-wrap gap-2 items-end">
          <FormField label="Código" className="space-y-1">
            <Input className="w-28" placeholder="MXZLO" value={nuevoCode} onChange={(e) => setNuevoCode(e.target.value)} />
          </FormField>
          <FormField label="Nombre" className="space-y-1">
            <Input className="w-48" placeholder="Manzanillo" value={nuevoName} onChange={(e) => setNuevoName(e.target.value)} />
          </FormField>
          <FormField label="País" className="space-y-1">
            <Input className="w-40" placeholder="México" value={nuevoCountry} onChange={(e) => setNuevoCountry(e.target.value)} />
          </FormField>
          <Button
            size="sm"
            onClick={handleAgregarPuerto}
            disabled={agregarPuerto.isPending || !nuevoCode.trim() || !nuevoName.trim() || !nuevoCountry.trim()}
          >
            <Plus className="size-4 mr-1" /> Agregar
          </Button>
        </div>
        )}

        <CatalogListPanel
          entidad="puerto"
          query={query}
          onVisibilidad={toggleActivo.mutate}
          onEliminar={setPuertoAEliminar}
          eliminando={eliminarPuerto.isPending}
        />
      </CardContent>
      <DoubleConfirmDeleteDialog
        open={!!puertoAEliminar}
        onOpenChange={(open) => { if (!open) setPuertoAEliminar(null); }}
        entityName={puertoAEliminar ? `el puerto "${puertoAEliminar.name}" del catálogo compartido` : "este puerto del catálogo compartido"}
        description="Esta eliminación afecta al catálogo de todas las empresas. Para ocultarlo sólo en la empresa activa, usa Visible en mi empresa."
        finalDescription={`Confirma la eliminación del puerto "${puertoAEliminar?.name ?? ""}" del catálogo compartido de todas las empresas.`}
        isPending={eliminarPuerto.isPending}
        onConfirm={() => {
          if (puertoAEliminar) eliminarPuerto.mutate(puertoAEliminar.id);
        }}
      />
    </Card>
  );
}
