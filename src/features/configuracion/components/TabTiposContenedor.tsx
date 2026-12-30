import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/shared/FormField";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";
import { useAllTiposContenedor, useAdminTiposContenedor } from "@/features/catalogos/hooks";
import { CatalogListPanel } from "./CatalogListPanel";
import DoubleConfirmDeleteDialog from "@/components/shared/DoubleConfirmDeleteDialog";
import { useAuth } from "@/lib/contexts/AuthContext";
import { puedeDarAltaCatalogo } from "../domain/permisosCatalogo";
import type { TipoContenedor } from "@/features/catalogos/services";

export default function TabTiposContenedor() {
  const query = useAllTiposContenedor();
  const { agregarTipo, toggleActivo, eliminarTipo } = useAdminTiposContenedor();
  const puedeCrear = puedeDarAltaCatalogo(useAuth().effectiveRole);
  const [nuevoCode, setNuevoCode] = useState("");
  const [nuevoName, setNuevoName] = useState("");
  // UX-01/UIA-05: eliminar exige confirmación de doble paso y sólo se ofrece
  // a quien puede administrar el tenant.
  const [tipoAEliminar, setTipoAEliminar] = useState<TipoContenedor | null>(null);

  const handleAgregar = () => {
    if (!nuevoCode.trim() || !nuevoName.trim()) return;
    agregarTipo.mutate(
      { code: nuevoCode.trim().toUpperCase(), name: nuevoName.trim() },
      { onSuccess: () => { setNuevoCode(""); setNuevoName(""); } }
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tipos de Contenedor</CardTitle>
        <CardDescription>Catálogo compartido. Enciende o apaga los tipos que quieres ver en tu empresa; no afecta a otras empresas.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {puedeCrear && (
        <div className="flex flex-wrap gap-2 items-end">
          <FormField label="Código" className="space-y-1">
            <Input className="w-28" placeholder="40HC" value={nuevoCode} onChange={(e) => setNuevoCode(e.target.value)} />
          </FormField>
          <FormField label="Nombre" className="space-y-1">
            <Input className="w-64" placeholder="40' High Cube" value={nuevoName} onChange={(e) => setNuevoName(e.target.value)} />
          </FormField>
          <Button
            size="sm"
            onClick={handleAgregar}
            disabled={agregarTipo.isPending || !nuevoCode.trim() || !nuevoName.trim()}
          >
            <Plus className="size-4 mr-1" /> Agregar
          </Button>
        </div>
        )}

        <CatalogListPanel
          entidad="tipo"
          query={query}
          onVisibilidad={toggleActivo.mutate}
          onEliminar={setTipoAEliminar}
          eliminando={eliminarTipo.isPending}
        />
      </CardContent>
      <DoubleConfirmDeleteDialog
        open={!!tipoAEliminar}
        onOpenChange={(open) => { if (!open) setTipoAEliminar(null); }}
        entityName={tipoAEliminar ? `el tipo de contenedor "${tipoAEliminar.name}" del catálogo compartido` : "este tipo de contenedor del catálogo compartido"}
        description="Esta eliminación afecta al catálogo de todas las empresas. Para ocultarlo sólo en la empresa activa, usa Visible en mi empresa."
        finalDescription={`Confirma la eliminación del tipo de contenedor "${tipoAEliminar?.name ?? ""}" del catálogo compartido de todas las empresas.`}
        isPending={eliminarTipo.isPending}
        onConfirm={() => {
          if (tipoAEliminar) eliminarTipo.mutate(tipoAEliminar.id);
        }}
      />
    </Card>
  );
}
