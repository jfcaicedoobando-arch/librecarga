import { useAuth } from "@/lib/contexts/AuthContext";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { useDocumentTitle } from "@/hooks/shared";
import CotizacionWizardLayout from "@/features/cotizacion/components/CotizacionWizardLayout";
import { ConflictoPestanaAlert } from "@/features/cotizacion/components/wizard/ConflictoPestanaAlert";
import { ConflictoSelloAlert } from "@/features/cotizacion/components/wizard/ConflictoSelloAlert";
import { DraftRestoreBanner } from "@/components/shared/DraftRestoreBanner";
import { CotizacionSuccessDialog } from "@/features/cotizacion/components/wizard/CotizacionSuccessDialog";
import { GuardarPlantillaDialog } from "@/features/cotizacion/components/wizard/GuardarPlantillaDialog";
import { PlantillaSelectorPaso1 } from "@/features/cotizacion/components/wizard/PlantillaSelectorPaso1";
import { OpcionesPricingCotizacion } from "@/features/cotizacion/components/wizard/OpcionesPricingCotizacion";
import { PageContainer } from "@/components/shared/PageContainer";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { useNuevaCotizacionPageController } from "./useNuevaCotizacionPageController";

export default function NuevaCotizacion() {
  useDocumentTitle("Nueva cotización");
  const { user } = useAuth();
  const { organizationId } = useOrgActiva();
  // Cambiar de usuario/tenant descarta la memoria React anterior antes de leer/escribir.
  return <NuevaCotizacionScope key={`${organizationId ?? ""}:${user?.id ?? ""}`} />;
}

function NuevaCotizacionScope() {
  const {
    w, clientes, catalogoClientes, organizationId, userId, canCrearEmbarqueDesdeCotizacion, plantillaId,
    draftDetectado, banderaBorrador, handleRestore, handleDiscard,
    conflictoExterno, descartarConflicto,
    conflictoSello, resincronizando, handleResincronizar, recargarPorConflictoSello,
    flushDraft, lastSavedAt, savedId, cerrarSuccess, closeSuccessAndGoTo,
    guardarPlantillaOpen, setGuardarPlantillaOpen, irAlListado, prefillTarifa, bloqueoClientePricing,
  } = useNuevaCotizacionPageController();

  if (bloqueoClientePricing) return <PageContainer>
    <ErrorStateInline title="Respuesta de Pricing pendiente de vincular" message={bloqueoClientePricing.mensaje}
      onRetry={bloqueoClientePricing.comprobar} />
  </PageContainer>;

  return (
    <>
      {banderaBorrador && draftDetectado && (
        <PageContainer noSpacing className="max-w-6xl pt-4">
          {/* UI-08: wrapper estándar PageContainer (antes div ad-hoc max-w-6xl). */}
          <DraftRestoreBanner
            savedAt={draftDetectado.savedAt}
            tieneBorradorEnErp={Boolean(draftDetectado.cotizacionId)}
            onRestore={handleRestore}
            onDiscard={handleDiscard}
          />
        </PageContainer>
      )}

      {conflictoExterno && <ConflictoPestanaAlert onDescartar={descartarConflicto} />}

      {/* v13.823.69: el borrador se restauró pero la cotización ya cambió en
          servidor. Se conserva todo lo capturado y NO se guarda encima. */}
      {conflictoSello && (
        <ConflictoSelloAlert
          onRecargar={recargarPorConflictoSello}
          onResincronizar={handleResincronizar}
          resincronizando={resincronizando}
        />
      )}

      {/* P2 (v13.295.0) — Empezar desde plantilla (sólo paso 1, sin cotización guardada). */}
      {w.currentStep === 1 && !w.cotizacionId && (
        <PlantillaSelectorPaso1
          organizationId={organizationId}
          form={w.form}
          plantillaId={banderaBorrador && draftDetectado ? null : plantillaId}
        />
      )}

      {w.currentStep === 1 && prefillTarifa && (
        <PageContainer noSpacing className="max-w-6xl pt-4">
          <EstadoTarifa prefill={prefillTarifa} />
        </PageContainer>
      )}
      {w.currentStep === 1 && !w.cotizacionId && <OpcionesPricingCotizacion form={w.form} />}

      <CotizacionWizardLayout
        w={w}
        clientes={clientes}
        catalogoClientes={catalogoClientes}
        title="Nueva cotización"
        subtitle="Completa los datos para crear una cotización"
        onBack={irAlListado}
        saveLabel="Guardar cotización"
        onFlushDraft={flushDraft}
        lastSavedAt={lastSavedAt}
        esAlta
      />

      <CotizacionSuccessDialog
        open={!!savedId}
        onOpenChange={(o) => { if (!o) cerrarSuccess(); }}
        folio={null}
        /* R215-COT-01: una cotización recién creada nunca está Aceptada, así que
           el diálogo ofrece "Ver cotización y aceptar" en vez de "Crear embarque". */
        estado={null}
        puedeCrearEmbarqueRol={canCrearEmbarqueDesdeCotizacion}
        onEnviarProforma={() => savedId && closeSuccessAndGoTo(`/cotizaciones/${savedId}?enviarProforma=1`)}
        onCrearEmbarque={() => savedId && closeSuccessAndGoTo(`/embarques/nuevo?fromCotizacion=${savedId}`)}
        onDuplicar={() => savedId && closeSuccessAndGoTo(`/cotizaciones/nueva?duplicar=${savedId}`)}
        onIrAlListado={() => closeSuccessAndGoTo("/cotizaciones")}
        onVerDetalle={() => savedId && closeSuccessAndGoTo(`/cotizaciones/${savedId}`)}
        onGuardarComoPlantilla={() => setGuardarPlantillaOpen(true)}
      />

      <GuardarPlantillaDialog
        open={guardarPlantillaOpen}
        onOpenChange={setGuardarPlantillaOpen}
        organizationId={organizationId}
        usuarioId={userId || null}
        values={w.form.getValues()}
      />
    </>
  );
}

function EstadoTarifa({ prefill }: { prefill: NonNullable<ReturnType<typeof useNuevaCotizacionPageController>["prefillTarifa"]> }) {
  if (prefill.estado === "validacion") {
    return <p role="alert" className="text-body-sm text-destructive">{prefill.mensaje} La captura actual se conserva.</p>;
  }
  if (prefill.estado === "error") {
    return <ErrorStateInline title="No se pudo cargar la tarifa de Pricing"
      message="Reintenta para aplicar la tarifa elegida. La captura actual se conserva."
      onRetry={prefill.reintentar} retrying={prefill.reintentando} />;
  }
  return <p role="status" className="text-body-sm text-muted-foreground">Cargando tarifa de Pricing…</p>;
}
