import { useCallback, useEffect, useState } from "react";
import { useParams, useSearchParams, Navigate } from "react-router";
import { FormProvider } from "react-hook-form";
import { Skeleton, SkeletonGroup } from "@/components/ui/skeleton";

import { useEditarEmbarqueWizard } from "@/features/embarques/hooks";
import { EmbarqueWizardLayout } from "@/features/embarques/components/EmbarqueWizardLayout";
import { StepDatosGenerales } from "@/features/embarques/components/StepDatosGenerales";
import { StepDatosRuta } from "@/features/embarques/components/StepDatosRuta";
import { StepCostosPrecios } from "@/features/embarques/components/StepCostosPrecios";
import { labelExpediente } from "@/lib/domain/labelExpediente";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { useDocumentTitle } from "@/hooks/shared";

import {
  pasosEditarEmbarque, resolverPasoEditarEmbarque, subtituloEditarEmbarque, embarqueEstaBloqueado,
} from "@/features/embarques/domain/pasosEditarEmbarque";

import { useRegisterBreadcrumbLabel } from "@/lib/contexts/BreadcrumbContext";
import { PageContainer } from "@/components/shared/PageContainer";
import { DetailNotFound } from "@/components/shared/DetailNotFound";
import { PackageX } from "lucide-react";
import { EmbarqueBloqueadoAlert } from "@/features/embarques/components/EmbarqueBloqueadoAlert";
import { EditarEmbarqueError } from "@/features/embarques/components/EditarEmbarqueError";
import { EditarEmbarqueModales } from "@/features/embarques/components/facturacion/EditarEmbarqueModales";

export default function EditarEmbarque() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  // P2-3 (R5): roles de sólo lectura no deben poder entrar por deep-link al wizard.
  const { canEdit, canEditCostosEmbarque } = usePermissions();
  const {
    embarque, isLoading, isError, errorCarga, refetch, methods, currentStep, setCurrentStep,
    clientes, proveedoresDb, contactos, selectedCliente,
    handleMsdsUpload, handleSave, isPending, revisionFiscal, responderRevisionFiscal,
    margenConfirmacion, responderMargenConfirmacion, volverAlDetalle, conceptosForm,
    validateStep, validationErrors, cotizacionVinculada, cotizacionesAceptadas,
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
      <PageContainer noSpacing>
        <div className="flex flex-col h-[calc(100dvh-4rem)]">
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
      </PageContainer>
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
      <DetailNotFound
        icon={PackageX}
        title="Embarque no encontrado"
        description="El embarque que buscas no existe, fue eliminado o no tienes permiso para verlo."
        backTo="/embarques"
        backLabel="Volver a Embarques"
      />
    );
  }

  // La base de datos bloquea cualquier escritura sobre un embarque cerrado o cancelado
  // (`Embarque cerrado: usa reabrir_embarque…`). Evitamos que el usuario llene
  // el wizard para toparse con el error hasta el guardado final.
  if (embarqueEstaBloqueado(embarque.estado)) {
    return (
      <EmbarqueBloqueadoAlert
        estado={embarque.estado}
        expediente={embarque.expediente}
        onVolver={volverAlDetalle}
      />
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
        {currentStep === 2 && <StepDatosRuta errors={validationErrors[2]} />}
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
