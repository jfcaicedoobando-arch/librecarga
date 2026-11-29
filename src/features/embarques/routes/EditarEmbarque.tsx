import { useCallback, useEffect, useState } from "react";
import { useParams, useSearchParams, Navigate } from "react-router";
import { FormProvider } from "react-hook-form";
import { Skeleton, SkeletonGroup } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { Lock } from "lucide-react";

import { useEditarEmbarqueWizard } from "@/features/embarques/hooks";
import { EmbarqueWizardLayout } from "@/features/embarques/components/EmbarqueWizardLayout";
import { StepDatosGenerales } from "@/features/embarques/components/StepDatosGenerales";
import { StepDatosRuta } from "@/features/embarques/components/StepDatosRuta";
import { StepCostosPrecios } from "@/features/embarques/components/StepCostosPrecios";
import { labelExpediente } from "@/lib/domain/labelExpediente";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { useVolver } from "@/hooks/shared/useVolver";
import { useDocumentTitle } from "@/hooks/shared";

import {
  pasosEditarEmbarque, resolverPasoEditarEmbarque, subtituloEditarEmbarque, embarqueEstaCerrado,
} from "@/features/embarques/domain/pasosEditarEmbarque";

import { useRegisterBreadcrumbLabel } from "@/lib/contexts/BreadcrumbContext";
import { PageContainer } from "@/components/shared/PageContainer";
import { EditarEmbarqueError } from "@/features/embarques/components/EditarEmbarqueError";
import { EditarEmbarqueModales } from "@/features/embarques/components/facturacion/EditarEmbarqueModales";

export default function EditarEmbarque() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  // P2-3 (R5): roles de sólo lectura no deben poder entrar por deep-link al wizard.
  const { canEdit, canEditCostosEmbarque } = usePermissions();
  const volver = useVolver("/embarques");
  const {
    embarque, isLoading, isError, errorCarga, refetch, methods, currentStep, setCurrentStep,
    clientes, proveedoresDb, contactos, selectedCliente,
    handleMsdsUpload, handleSave, isPending, revisionFiscal, responderRevisionFiscal,
    margenConfirmacion, responderMargenConfirmacion, volverAlDetalle, conceptosForm,
    validateStep, cotizacionVinculada, cotizacionesAceptadas,
  } = useEditarEmbarqueWizard(id);
  useRegisterBreadcrumbLabel(id, embarque?.expediente);
  // Antes el título del navegador quedaba con el de la pantalla anterior
  // (p. ej. "Cotizaciones") porque esta ruta no lo actualizaba. Estático para
  // no elevar la complejidad del componente; el expediente va en el breadcrumb.
  useDocumentTitle("Editar embarque");

  // B1 (v13.823.395): el paso 3 edita costos y pricing. Coordinador logístico y
  // gerente de operaciones sólo LEEN costos, así que para ellos el wizard
  // termina en el paso 2; un deep-link a `?step=3` cae al paso 1.
  const steps = pasosEditarEmbarque(canEditCostosEmbarque);
  const totalSteps = steps.length;

  useEffect(() => {
    const paso = resolverPasoEditarEmbarque(searchParams.get("step"), totalSteps);
    if (paso !== null) setCurrentStep(paso);
  }, [searchParams, setCurrentStep, totalSteps]);

  const {
    conceptosVenta, conceptosCosto,
    updateConceptoVenta, addConceptoVenta, removeConceptoVenta,
    updateConceptoCosto, addConceptoCosto, removeConceptoCosto,
    subtotalVenta, totalCosto, utilidadEstimada,
  } = conceptosForm;

  // P2 — protección real de cambios: los conceptos viven fuera de RHF, así que
  // marcamos "tocado" cuando el usuario los edita. Junto con
  // `formState.isDirty` cubre el aviso desde el paso 1.
  const [conceptosTocados, setConceptosTocados] = useState(false);
  const marcar = useCallback(<A extends unknown[]>(fn: (...args: A) => void) =>
    (...args: A) => { setConceptosTocados(true); fn(...args); }, []);
  const hayCambiosSinGuardar = methods.formState.isDirty || conceptosTocados;

  if (isLoading) {
    return (
      <div className="flex flex-col h-[calc(100vh-4rem)] -m-6">
        <SkeletonGroup className="flex-none border-b bg-background p-4 space-y-3">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-8 w-full" />
        </SkeletonGroup>
        <div className="flex-1 overflow-y-auto p-4">
          <SkeletonGroup className="max-w-4xl mx-auto space-y-4">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-64 w-full" />
          </SkeletonGroup>
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <EditarEmbarqueError description={errorCarga} onRetry={() => void refetch()}
        isDirty={hayCambiosSinGuardar && !isPending} />
    );
  }

  if (!canEdit) {
    return <Navigate to={`/embarques/${id}`} replace state={{ from: "/embarques" }} />;
  }

  if (!embarque) {
    return (
      <PageContainer>
        <div className="flex flex-col items-center justify-center py-16">
          <p className="text-muted-foreground">Embarque no encontrado</p>
          <Button variant="outline" className="mt-4" onClick={volver}>Volver</Button>
        </div>
      </PageContainer>
    );
  }

  // La base de datos bloquea cualquier escritura sobre un embarque cerrado
  // (`Embarque cerrado: usa reabrir_embarque…`). Evitamos que el usuario llene
  // el wizard para toparse con el error hasta el guardado final.
  if (embarqueEstaCerrado(embarque.estado)) {
    return (
      <PageContainer className="max-w-xl">
        <Alert>
          <Lock className="h-4 w-4" />
          <AlertTitle>Embarque cerrado</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>
              El expediente {embarque.expediente} está cerrado, por lo que sus datos ya no
              se pueden editar. Un administrador debe reabrirlo desde la pestaña
              «Cierre» del detalle para volver a modificarlo.
            </p>
            <Button variant="outline" size="sm" onClick={volverAlDetalle}>
              Ir al detalle del embarque
            </Button>
          </AlertDescription>
        </Alert>
      </PageContainer>
    );
  }


  return (
    <FormProvider {...methods}>
      <EmbarqueWizardLayout
        title={`Editar embarque ${labelExpediente(embarque.expediente, embarque.id)}`}
        subtitle={subtituloEditarEmbarque(canEditCostosEmbarque)}
        steps={steps}
        currentStep={currentStep}
        setCurrentStep={setCurrentStep}
        totalSteps={totalSteps}
        isPending={isPending}
        saveLabel="Guardar Cambios"
        onBack={volverAlDetalle}
        onFinish={handleSave}
        // R257-05: los conceptos de costo/venta viven en `useConceptosForm`
        // (useState fuera de RHF), así que `formState.isDirty` no los detecta.
        // Se conserva la protección conservadora por paso para no perder
        // ediciones; afinar el detector queda como pendiente declarado.
        validateStep={validateStep}
        isDirty={hayCambiosSinGuardar}
      >
        {currentStep === 1 && (
          <StepDatosGenerales
            clientes={clientes}
            clienteNombre={selectedCliente?.nombre || ''}
            contactos={contactos}
            onMsdsUpload={handleMsdsUpload}
            cotizacionVinculada={cotizacionVinculada}
            cotizacionesAceptadas={cotizacionesAceptadas}
            mostrarSelectorExpediente={false}
            esBorrador={embarque.estado === "Borrador"}
          />
        )}
        {currentStep === 2 && <StepDatosRuta />}
        {currentStep === 3 && canEditCostosEmbarque && (
          <StepCostosPrecios
            conceptosVenta={conceptosVenta}
            conceptosCosto={conceptosCosto}
            proveedoresDb={proveedoresDb}
            subtotalVenta={subtotalVenta}
            totalCosto={totalCosto}
            utilidadEstimada={utilidadEstimada}
            updateConceptoVenta={marcar(updateConceptoVenta)}
            addConceptoVenta={marcar(addConceptoVenta)}
            removeConceptoVenta={marcar(removeConceptoVenta)}
            updateConceptoCosto={marcar(updateConceptoCosto)}
            addConceptoCosto={marcar(addConceptoCosto)}
            removeConceptoCosto={marcar(removeConceptoCosto)}
            embarqueId={id}
          />
        )}
      </EmbarqueWizardLayout>
      <EditarEmbarqueModales
        revisionFiscal={revisionFiscal}
        clientes={clientes}
        responderRevisionFiscal={responderRevisionFiscal}
        margenConfirmacion={margenConfirmacion}
        responderMargenConfirmacion={responderMargenConfirmacion}
      />
    </FormProvider>
  );
}
