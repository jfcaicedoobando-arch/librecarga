import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/shared/FormField";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";
import { useAllNavieras, useAdminNavieras } from "@/features/catalogos/hooks";
import { CatalogListPanel } from "./CatalogListPanel";
import { NavieraFormDialog } from "@/features/catalogos";
import DoubleConfirmDeleteDialog from "@/components/shared/DoubleConfirmDeleteDialog";
import type { Naviera } from "@/features/catalogos/services";
import { useAuth } from "@/lib/contexts/AuthContext";
import { puedeDarAltaCatalogo } from "../domain/permisosCatalogo";

export default function TabNavieras() {
  const query = useAllNavieras();
  const { agregarNaviera, toggleActivo, eliminarNaviera } = useAdminNavieras();
  const puedeCrear = puedeDarAltaCatalogo(useAuth().effectiveRole);
  const [nuevoCode, setNuevoCode] = useState("");
  const [nuevoName, setNuevoName] = useState("");
  // Q-13/Q-12 (Ola 4): edición reutiliza el mismo `NavieraFormDialog` del
  // empty-state de `NavieraSelect` — un solo lugar cuida el fix de overlay.
  const [navieraEnEdicion, setNavieraEnEdicion] = useState<Naviera | null>(null);
  // UX-01/UIA-05: eliminar exige confirmación de doble paso y sólo se ofrece
  // a quien puede administrar el tenant.
  const [navieraAEliminar, setNavieraAEliminar] = useState<Naviera | null>(null);

  const handleAgregar = () => {
    if (!nuevoCode.trim() || !nuevoName.trim()) return;
    agregarNaviera.mutate(
      { code: nuevoCode.trim().toUpperCase(), name: nuevoName.trim() },
      { onSuccess: () => { setNuevoCode(""); setNuevoName(""); } }
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Catálogo de Navieras</CardTitle>
        <CardDescription>Catálogo compartido. Enciende o apaga las navieras que quieres ver en tu empresa; no afecta a otras empresas.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {puedeCrear && (
        <div className="flex flex-wrap gap-2 items-end">
          <FormField label="Código" className="space-y-1">
            <Input className="w-28" placeholder="MAERSK" value={nuevoCode} onChange={(e) => setNuevoCode(e.target.value)} />
          </FormField>
          <FormField label="Nombre" className="space-y-1">
            <Input className="w-64" placeholder="Maersk Line" value={nuevoName} onChange={(e) => setNuevoName(e.target.value)} />
          </FormField>
          {/* UX-16: sin campos completos el submit fallaba en silencio (early
              return de handleAgregar); ahora el botón se deshabilita. */}
          <Button
            size="sm"
            onClick={handleAgregar}
            disabled={agregarNaviera.isPending || !nuevoCode.trim() || !nuevoName.trim()}
          >
            <Plus className="h-4 w-4 mr-1" /> Agregar
          </Button>
        </div>
        )}

        <CatalogListPanel
          entidad="naviera"
          query={query}
          onVisibilidad={toggleActivo.mutate}
          onEditar={setNavieraEnEdicion}
          onEliminar={setNavieraAEliminar}
          eliminando={eliminarNaviera.isPending}
        />
      </CardContent>
      <NavieraFormDialog
        open={!!navieraEnEdicion}
        onOpenChange={(open) => { if (!open) setNavieraEnEdicion(null); }}
        naviera={navieraEnEdicion}
      />
      <DoubleConfirmDeleteDialog
        open={!!navieraAEliminar}
        onOpenChange={(open) => { if (!open) setNavieraAEliminar(null); }}
        entityName={navieraAEliminar ? `la naviera "${navieraAEliminar.name}" del catálogo compartido` : "esta naviera del catálogo compartido"}
        description="Esta eliminación afecta al catálogo de todas las empresas. Para ocultarla sólo en la empresa activa, usa Visible en mi empresa."
        finalDescription={`Confirma la eliminación de la naviera "${navieraAEliminar?.name ?? ""}" del catálogo compartido de todas las empresas.`}
        isPending={eliminarNaviera.isPending}
        onConfirm={() => {
          if (navieraAEliminar) eliminarNaviera.mutate(navieraAEliminar.id);
        }}
      />
    </Card>
  );
}
