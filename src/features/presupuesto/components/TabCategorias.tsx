/**
 * Tab Configuración de categorías presupuestales.
 * v13.232.0 · Confirmación migrada a `ConfirmActionDialog` (Lote 7d.2).
 * Tabla migrada a `DataTable` (Ola F, punto 8).
 */
import { useState } from "react";
import { notifySuccess } from "@/lib/ui/appFeedback";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CardSkeleton } from "@/components/shared/skeletons";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { COL_W } from "@/components/shared/dataTable/columnWidths";
import { useOrganization } from "@/lib/contexts/OrganizationContext";
import {
  usePresupuestoCategorias, useEliminarCategoriaPresupuesto,
} from "@/features/presupuesto/hooks";
import { seedCategoriasDefault } from "@/features/presupuesto/services";
import type { CategoriaPresupuesto } from "@/features/presupuesto/services";
import { DialogCategoria } from "./DialogCategoria";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { Hint } from "@/components/shared/Hint";

import { notifyError } from "@/lib/ui/appFeedback";
import { getErrorMessage } from "@/lib/errors";

function tipoLabelDe(c: CategoriaPresupuesto): string {
  if (c.tipo_contable === "CostoDirectoEmbarque") return "Costos directos de embarque (COGS)";
  if (c.tipo_contable === "Venta") return "Gastos de venta";
  return "Gastos de administración";
}

export function TabCategorias() {
  const { organizationId } = useOrganization();
  const cats = usePresupuestoCategorias(false);
  const eliminar = useEliminarCategoriaPresupuesto();
  const [open, setOpen] = useState(false);
  const [editar, setEditar] = useState<CategoriaPresupuesto | null>(null);
  const [borrarId, setBorrarId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  const handleSeed = async () => {
    if (!organizationId || seeding) return;
    setSeeding(true);
    try {
      await seedCategoriasDefault(organizationId);
      notifySuccess(undefined, { title: "Categorías por defecto creadas" });
      cats.refetch();
    } catch (e) {
      notifyError(undefined, { title: "No se pudieron crear las categorías por defecto", description: getErrorMessage(e), error: e, method: "FEATURES_PRESUPUESTO_COMPONENTS_TABCATEGORIAS_1" });
    } finally {
      setSeeding(false);
    }
  };

  const handleEliminar = async () => {
    if (!borrarId || eliminar.isPending) return;
    try {
      await eliminar.mutateAsync(borrarId);
      notifySuccess(undefined, { title: "Categoría eliminada" });
      setBorrarId(null);
    } catch (e) {
      notifyError(undefined, { title: "No se pudo eliminar la categoría", description: getErrorMessage(e), error: e, method: "FEATURES_PRESUPUESTO_COMPONENTS_TABCATEGORIAS_2" });
    }
  };

  if (cats.isError) {
    return (
      <ErrorStateInline
        title="No pudimos cargar las categorías"
        message="Reintenta la consulta para revisar la configuración del presupuesto."
        onRetry={() => void cats.refetch()}
        retrying={cats.isFetching}
      />
    );
  }
  if (!cats.isSuccess) return <CardSkeleton lines={6} />;
  const sinDatos = cats.data.length === 0;

  const columns: ColumnDef<CategoriaPresupuesto, unknown>[] = defineColumns<CategoriaPresupuesto>([
    { id: "nombre", header: "Nombre", meta: { width: COL_W.texto, className: "font-medium" }, cell: ({ row }) => row.original.nombre },
    {
      id: "tipo", header: "Tipo contable", meta: { width: COL_W.ruta },
      cell: ({ row }) => {
        const esGastoFijo = row.original.tipo_contable !== "CostoDirectoEmbarque";
        return <Badge variant={esGastoFijo ? "secondary" : "outline"}>{tipoLabelDe(row.original)}</Badge>;
      },
    },
    { id: "orden", header: "Orden", meta: { width: COL_W.tiny, align: "right" }, cell: ({ row }) => row.original.orden },
    {
      id: "activa", header: "Activa", meta: { width: COL_W.short, align: "center" },
      cell: ({ row }) => (row.original.activa ? "Sí" : "No"),
    },
    {
      id: "acciones", header: "Acciones", meta: { width: COL_W.short, align: "right" },
      cell: ({ row }) => {
        const c = row.original;
        return (
          <div className="flex justify-end gap-1">
            <Hint label="Editar">
              <Button variant="ghost" size="sm" onClick={() => { setEditar(c); setOpen(true); }} aria-label={`Editar categoría ${c.nombre}`}>
                <Pencil className="h-3.5 w-3.5" aria-hidden />
              </Button>
            </Hint>
            <Hint label="Eliminar">
              <Button variant="ghost" size="sm" onClick={() => setBorrarId(c.id)} aria-label={`Eliminar categoría ${c.nombre}`}>
                <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden />
              </Button>
            </Hint>
          </div>
        );
      },
    },
  ]);

  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center">
        <SectionHeading as="h3">Categorías de gasto de administración</SectionHeading>
        <div className="flex gap-2">
          {sinDatos && (
            <Button variant="outline" size="sm" onClick={handleSeed} disabled={seeding} loading={seeding}>
              {seeding ? "Creando…" : "Crear 6 categorías por defecto"}
            </Button>
          )}
          <Button size="sm" onClick={() => { setEditar(null); setOpen(true); }}>
            <Plus className="h-4 w-4 mr-1" /> Nueva
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {sinDatos ? (
            <p className="p-4 text-body-sm text-muted-foreground">
              Sin categorías. Crea las 6 por defecto (Nómina, Renta, Servicios, Marketing, Comisiones, Otros) o agrega manualmente.
            </p>
          ) : (
            <ResponsiveDataTable
              columns={columns}
              data={cats.data}
              rowKey={(c) => c.id}
              density={TABLE_DENSITY.embebida}
              mobileCard={(c) => (
                <div className="space-y-2 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-body-sm font-semibold truncate">{c.nombre}</p>
                      <Badge variant={c.tipo_contable !== "CostoDirectoEmbarque" ? "secondary" : "outline"} size="sm" className="mt-1">
                        {tipoLabelDe(c)}
                      </Badge>
                    </div>
                    <Badge variant={c.activa ? "success" : "neutral"} size="sm">{c.activa ? "Activa" : "Inactiva"}</Badge>
                  </div>
                  <div className="flex items-center justify-between text-label text-muted-foreground pt-1 border-t">
                    <span className="tabular-nums">Orden: {c.orden}</span>
                    <div className="flex gap-1">
                      <Button variant="ghost" size="sm" onClick={() => { setEditar(c); setOpen(true); }} aria-label={`Editar categoría ${c.nombre}`}>
                        <Pencil className="h-3.5 w-3.5 mr-1" aria-hidden /> Editar
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setBorrarId(c.id)} aria-label={`Eliminar categoría ${c.nombre}`}>
                        <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden />
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            />
          )}
        </CardContent>
      </Card>

      <DialogCategoria open={open} onOpenChange={setOpen} categoria={editar} />

      <ConfirmActionDialog
        open={!!borrarId}
        onOpenChange={(v) => { if (!v && !eliminar.isPending) setBorrarId(null); }}
        title="Eliminar categoría"
        variant="destructive"
        confirmLabel="Eliminar"
        isPending={eliminar.isPending}
        onConfirm={handleEliminar}
        description="También se eliminarán los montos presupuestados asociados. Las facturas mantendrán su histórico sin categoría."
      />
    </div>
  );
}
