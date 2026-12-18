/**
 * Controlador de página de "Nueva cotización" (paso 6 auditoría).
 *
 * Extrae de `NuevaCotizacion.tsx` toda la coordinación superior: título del
 * documento, navegación y `?oportunidad=`, identidad/organización/permisos,
 * catálogo de clientes, instanciación explícita de las cuatro mutaciones,
 * estado del success dialog y de la plantilla, `onFinalized` + limpieza del
 * borrador, wizard, restauración de borrador (reutiliza `useDraftRestore`,
 * con snapshot de ventas), prefill del CRM y autoguardado/conflicto.
 *
 * La ruta queda como composición/render; la identidad monta un wizard aislado.
 */
import { useCallback, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { usePermissions, useDocumentTitle } from "@/hooks/shared";
import { useRegistrarActividad } from "@/features/auditoria";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { useAuth } from "@/lib/contexts/AuthContext";
import { useClientesForSelect } from "@/features/cliente/hooks";
import {
  useCreateCotizacion,
  useUpdateCotizacion,
  useUpsertCotizacionCostos,
  useCotizacionWizardForm,
} from "@/features/cotizacion/hooks";
import {
  useCotizacionDraftAutosave,
  clearDraft,
} from "@/features/cotizacion/hooks/wizard/useCotizacionDraftAutosave";
import { usePrefillProspectoOportunidad } from "@/features/cotizacion/hooks/wizard/usePrefillProspectoOportunidad";
import { usePrefillOportunidadCliente } from "@/features/cotizacion/hooks/wizard/usePrefillOportunidadCliente";
import { usePrefillContextoPricing } from "@/features/cotizacion/hooks/wizard/usePrefillContextoPricing";
import { useDraftRestore } from "./useDraftRestore";
import { permitePrecargarClienteDeFicha, usePrefillClienteTarifa } from "@/features/cotizacion/hooks/wizard/usePrefillClienteTarifa";
import { usePrefillTarifaAerea } from "@/features/cotizacion/hooks/wizard/usePrefillTarifaAerea";
import { usePrefillAlmacenaje } from "@/features/cotizacion/hooks/wizard/usePrefillAlmacenaje";

const noopToast = () => {};

function permitePrefill(id: string | null, permitePrefillProspecto: boolean, cotizacionId: string | null) {
  return Boolean(id) && permitePrefillProspecto && !cotizacionId;
}

export function useNuevaCotizacionPageController() {
  useDocumentTitle("Nueva cotización");
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // CRM-COT-01: llegada desde una oportunidad de prospecto del CRM.
  const oportunidadPrefill = searchParams.get("oportunidad");
  // Llegada desde una opción de Pricing ("Cotizar con esta opción").
  const tarifaPrefill = searchParams.get("tarifa");
  const { user } = useAuth();
  const { organizationId } = useOrgActiva();
  const { canCrearEmbarqueDesdeCotizacion } = usePermissions();
  const catalogoClientes = useClientesForSelect();
  const clientes = catalogoClientes.data ?? [];
  const userId = user?.id ?? "";

  // P2 (v13.295.0) — Guardar como plantilla desde el success dialog.
  const [guardarPlantillaOpen, setGuardarPlantillaOpen] = useState(false);

  // P0 — Success dialog post-guardado.
  const [draftFinalizado, setDraftFinalizado] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  const handleFinalized = useCallback((id: string) => {
    setSavedId(id);
    setDraftFinalizado(true);
    clearDraft(userId, organizationId);
  }, [userId, organizationId]);

  // Mutaciones en variables nominales (no hooks anidados en el object literal).
  const crearCotizacion = useCreateCotizacion();
  const updateCotizacion = useUpdateCotizacion();
  const upsertCostos = useUpsertCotizacionCostos();
  const registrarActividad = useRegistrarActividad();

  const w = useCotizacionWizardForm({
    navigate,
    toast: noopToast,
    userEmail: user?.email ?? "",
    clientes,
    mutations: { crearCotizacion, updateCotizacion, upsertCostos, registrarActividad },
    onFinalized: handleFinalized,
  });

  const {
    restaurando, pendienteBorrador, draftDetectado, banderaBorrador, conflictoSello, permitePrefillProspecto,
    resincronizando, handleResincronizar, handleRestore, handleDiscard,
  } = useDraftRestore({
    form: w.form,
    userId,
    organizationId,
    setCotizacionId: w.setCotizacionId,
    setCurrentStep: w.setCurrentStep,
    setCostosInternos: w.setCostosInternos,
    cotizacionId: w.cotizacionId,
    setConceptosUSD: w.setConceptosUSD,
    setConceptosMXN: w.setConceptosMXN,
    setTipoCambioUsd: w.setTipoCambioUsd,
    restaurarCostosSincronizados: w.restaurarCostosSincronizados,
    resincronizarSello: w.resincronizarSello,
  });
  const borradorBloqueaEdicion = restaurando || Boolean(pendienteBorrador) || conflictoSello;

  // CRM-COT-01: sólo se precarga si no hay borrador vivo ni cotización creada,
  // para no reemplazar en silencio lo que el usuario ya tenía capturado.
  usePrefillProspectoOportunidad({
    form: w.form,
    oportunidadId: oportunidadPrefill,
    enabled: !tarifaPrefill && permitePrefill(oportunidadPrefill, permitePrefillProspecto, w.cotizacionId),
  });
  usePrefillOportunidadCliente({
    form: w.form,
    oportunidadId: oportunidadPrefill,
    enabled: !tarifaPrefill && permitePrefill(oportunidadPrefill, permitePrefillProspecto, w.cotizacionId),
  });
  const prefillPricing = usePrefillContextoPricing({
    form: w.form,
    tarifaId: tarifaPrefill,
    oportunidadId: oportunidadPrefill,
    solicitudId: searchParams.get("solicitud"),
    organizationId,
    enabled: permitePrefill(tarifaPrefill, permitePrefillProspecto, w.cotizacionId),
  });
  const tarifaAerea = searchParams.get("tarifaAerea");
  const habilitarTarifaAerea = Boolean(tarifaAerea) && !w.cotizacionId && !borradorBloqueaEdicion;
  const prefillTarifaAereaResultado = usePrefillTarifaAerea(w.form, organizationId, tarifaAerea, searchParams.get("solicitud"),
    habilitarTarifaAerea);
  const tarifaAlmacenaje = searchParams.get("tarifaAlmacenaje");
  const prefillAlmacenajeResultado = usePrefillAlmacenaje({
    form: w.form, organizationId, tarifaId: tarifaAlmacenaje, solicitudId: searchParams.get("solicitud"),
    enabled: Boolean(tarifaAlmacenaje) && !w.cotizacionId && !borradorBloqueaEdicion, setCostos: w.setCostosInternos,
  });
  const prefillTarifa = prefillTarifaAereaResultado ?? prefillAlmacenajeResultado;
  const clientePrefill = searchParams.get("cliente");
  const clienteDisponible = permitePrecargarClienteDeFicha({
    params: searchParams, clientes, organizationId, error: catalogoClientes.isError,
    habilitado: permitePrefill(clientePrefill, permitePrefillProspecto, w.cotizacionId),
  });
  usePrefillClienteTarifa(w.form, clientePrefill, prefillPricing.estado === "aplicado" || clienteDisponible);

  const autosaveEnabled = Boolean(userId && organizationId) && !draftFinalizado;
  const { flush: flushDraft, lastSavedAt, conflictoExterno, descartarConflicto } = useCotizacionDraftAutosave({
    form: w.form,
    userId,
    organizationId,
    enabled: autosaveEnabled,
    cotizacionId: w.cotizacionId,
    currentStep: w.currentStep,
    costosInternos: w.costosInternos,
    conceptosUSD: w.conceptosUSD,
    conceptosMXN: w.conceptosMXN,
    tipoCambioUsd: w.tipoCambioUsd,
    getCostosSincronizados: w.getCostosSincronizados,
    // v13.823.69: el borrador guarda el sello optimista vigente.
    selloActual: w.selloActual,
    paused: borradorBloqueaEdicion,
  });

  const closeSuccessAndGoTo = useCallback((to: string) => {
    setSavedId(null);
    navigate(to);
  }, [navigate]);

  const cerrarSuccess = useCallback(() => setSavedId(null), []);

  const recargarPorConflictoSello = useCallback(() => {
    const id = w.cotizacionId ?? draftDetectado?.cotizacionId;
    navigate(id ? `/cotizaciones/${id}/editar` : "/cotizaciones");
  }, [navigate, w.cotizacionId, draftDetectado]);

  const irAlListado = useCallback(() => navigate("/cotizaciones"), [navigate]);

  return {
    w: { ...w, isPending: w.isPending || borradorBloqueaEdicion },
    prefillTarifa,
    bloqueoClientePricing: prefillPricing.bloqueoCliente,
    plantillaId: searchParams.get("plantilla"),
    clientes,
    catalogoClientes,
    organizationId,
    userId,
    canCrearEmbarqueDesdeCotizacion,
    // Borrador / conflictos
    draftDetectado,
    banderaBorrador,
    handleRestore,
    handleDiscard,
    conflictoExterno,
    descartarConflicto,
    conflictoSello,
    resincronizando,
    handleResincronizar,
    recargarPorConflictoSello,
    flushDraft,
    lastSavedAt,
    // Success dialog + plantilla
    savedId,
    cerrarSuccess,
    closeSuccessAndGoTo,
    guardarPlantillaOpen,
    setGuardarPlantillaOpen,
    irAlListado,
  };
}
