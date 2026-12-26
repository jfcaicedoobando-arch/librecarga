import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/shared/FormField";
import { Button } from "@/components/ui/button";
import { SwitchVisibilidadOrg } from "./SwitchVisibilidadOrg";
import { Plus, Trash2 } from "lucide-react";
import { useAllPuertos, useAdminPuertos } from "@/features/catalogos/hooks";
import { CatalogListPanel } from "./CatalogListPanel";
import { normalizarBusqueda } from "@/lib/text/normalizarBusqueda";
import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import DoubleConfirmDeleteDialog from "@/components/shared/DoubleConfirmDeleteDialog";
import { usePermissions } from "@/hooks/shared";
import { useAuth } from "@/lib/contexts/AuthContext";
import { puedeDarAltaCatalogo } from "../domain/permisosCatalogo";

type Puerto = { id: string; code: string; name: string; country: string; activo: boolean; activoOrg?: boolean };

/** Lo que ve la empresa: global encendido y sin apagado propio. */
const visibleOrg = (p: Puerto) => p.activoOrg ?? p.activo;

export default function TabPuertos() {
  const query = useAllPuertos();
  const { data: puertos = [] } = query;
  const { agregarPuerto, toggleActivo, eliminarPuerto } = useAdminPuertos();
  const { isSuperAdmin } = usePermissions();
  const puedeCrear = puedeDarAltaCatalogo(useAuth().effectiveRole);
  const [puertoBusqueda, setPuertoBusqueda] = useState("");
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

  const termino = normalizarBusqueda(puertoBusqueda);
  const puertosFiltrados = termino
    ? puertos.filter((p) => [p.code, p.name, p.country]
      .some((valor) => normalizarBusqueda(valor).includes(termino)))
    : puertos;

  const columns: ColumnDef<Puerto, unknown>[] = defineColumns<Puerto>([
    { id: "code", header: "Código", meta: { className: "font-mono text-label" }, cell: ({ row }) => row.original.code },
    { id: "name", header: "Nombre", cell: ({ row }) => row.original.name },
    { id: "country", header: "País", cell: ({ row }) => row.original.country },
    {
      id: "activo", header: "Visible en mi empresa",
      meta: { className: "text-center", headerClassName: "text-center" },
      cell: ({ row }) => (
        <SwitchVisibilidadOrg
          visible={visibleOrg(row.original)}
          activoGlobal={row.original.activo}
          onChange={(checked) => toggleActivo.mutate({ id: row.original.id, activo: checked })}
          ariaLabel={visibleOrg(row.original) ? `Ocultar puerto ${row.original.name} en mi empresa` : `Mostrar puerto ${row.original.name} en mi empresa`}
        />
      ),
    },
    {
      id: "eliminar", header: "",
      meta: { headerClassName: "w-12" },
      // El catálogo es global: sólo la plataforma puede borrar filas. Las
      // empresas lo ocultan con el interruptor de arriba.
      cell: ({ row }) =>
        isSuperAdmin ? (
          <Button variant="ghost" size="icon" className="min-h-11 min-w-11 md:h-8 md:w-8 md:min-h-0 md:min-w-0 text-destructive hover:text-destructive" disabled={eliminarPuerto.isPending} onClick={() => setPuertoAEliminar(row.original)} aria-label={`Eliminar puerto ${row.original.name}`}>
            <Trash2 className="h-4 w-4" />
          </Button>
        ) : null,
    },
  ]);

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
          nombrePlural="puertos"
          columns={columns}
          items={puertos}
          filtered={puertosFiltrados}
          isVisible={visibleOrg}
          query={query}
          search={{ value: puertoBusqueda, onChange: setPuertoBusqueda, placeholder: "Buscar por código, nombre o país…", active: !!termino }}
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
