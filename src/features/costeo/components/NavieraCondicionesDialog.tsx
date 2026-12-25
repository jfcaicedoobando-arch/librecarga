/**
 * Diálogo de condiciones de naviera: carta garantía, días libres y tabulador
 * de demoras. Compartido por `CosteoNavieras` y `AgenteGarantias`.
 */
import { useCallback, useEffect, useState } from "react";
import { useOrganization } from "@/lib/contexts/OrganizationContext";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FileSignature, Info } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { NavieraCondicionForm } from "@/features/costeo/components/NavieraCondicionForm";
import { DemorasTarifaEditor } from "@/features/costeo/components/DemorasTarifaEditor";
import type { FilaNaviera } from "@/features/costeo/types/filaNaviera";

interface NavieraCondicionesDialogProps {
  seleccion: FilaNaviera | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
  organizationIdOverride?: string | null;
  proveedorFijo?: { id: string; nombre: string };
}

export function NavieraCondicionesDialog({
  seleccion: seleccionRecibida,
  onOpenChange,
  onSaved,
  organizationIdOverride,
  proveedorFijo,
}: NavieraCondicionesDialogProps) {
  const { organizationId: orgCtx } = useOrganization();
  const organizationId = organizationIdOverride ?? orgCtx;
  // No reutilizar un borrador ni una condición de la organización anterior.
  const seleccion = organizationId && (!seleccionRecibida?.condicion ||
    seleccionRecibida.condicion.organization_id === organizationId)
    ? seleccionRecibida : null;

  const [formState, setFormState] = useState({ isDirty: false, busy: false });
  const handleStateChange = useCallback((next: { isDirty: boolean; busy: boolean }) => {
    setFormState((prev) => (prev.isDirty === next.isDirty && prev.busy === next.busy ? prev : next));
  }, []);

  useEffect(() => {
    if (!seleccion) setFormState({ isDirty: false, busy: false });
  }, [seleccion]);

  return (
    <FormDialogShell
      open={!!seleccion}
      onOpenChange={(open) => { if (!open && formState.busy) return; onOpenChange(open); }}
      busy={formState.busy}
      isDirty={formState.isDirty}
      icon={FileSignature}
      title={seleccion ? `Condiciones — ${seleccion.naviera_nombre}` : "Condiciones"}
      description="Carta garantía, días libres y tabulador de demoras por tipo de contenedor."
      size="3xl"
      footer={
        <FormDialogCancelarBoton onCancelar={() => onOpenChange(false)} disabled={formState.busy}>
          Cerrar
        </FormDialogCancelarBoton>
      }
    >
      {seleccion && (
        <Tabs
          key={`${organizationId}:${seleccion.naviera_id}:${seleccion.condicion?.id ?? "nueva"}`}
          defaultValue="condiciones"
        >
          <TabsList>
            <TabsTrigger value="condiciones">Condiciones</TabsTrigger>
            <TabsTrigger
              value="demoras"
              disabled={!seleccion.condicion}
              aria-describedby={seleccion.condicion ? undefined : "requisito-tabulador-demoras"}
            >
              Tabulador de demoras
            </TabsTrigger>
          </TabsList>
          {!seleccion.condicion && (
            <Alert variant="info" role="note" className="mt-3">
              <Info className="h-4 w-4" aria-hidden />
              <AlertDescription id="requisito-tabulador-demoras">
                Guarda las condiciones generales para habilitar el tabulador de demoras.
              </AlertDescription>
            </Alert>
          )}
          <TabsContent value="condiciones" forceMount className="pt-4 data-[state=inactive]:hidden">
            <NavieraCondicionForm
              navieraId={seleccion.naviera_id}
              navieraNombre={seleccion.naviera_nombre}
              existente={seleccion.condicion}
              onSaved={onSaved}
              onStateChange={handleStateChange}
              organizationIdOverride={organizationIdOverride}
              proveedorFijo={proveedorFijo}
            />
          </TabsContent>
          <TabsContent value="demoras" forceMount className="pt-4 data-[state=inactive]:hidden">
            {seleccion.condicion && <DemorasTarifaEditor navieraCondicionId={seleccion.condicion.id} />}
          </TabsContent>
        </Tabs>
      )}
    </FormDialogShell>
  );
}

