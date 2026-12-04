import { useState, useCallback, type SetStateAction } from "react";
import { useForm } from "react-hook-form";
import type { NavigateFunction } from "react-router";
import type { ConceptoVentaCotizacion, CotizacionRow, CreateCotizacionInput } from "@/features/cotizacion/hooks/useCotizaciones";
import type { CostoCotizacion } from "@/features/cotizacion/hooks/useCotizacionCostos";
import type { FilaCostoLocal } from "@/features/cotizacion/types";
import { buildPaso1Data as buildPaso1Mapper } from "@/features/cotizacion/domain/mappers/cotizacion";
import {
  buildCotizacionDefaultValues,
  buildCotizacionInitialCostos,
  type CotizacionFormValues,
  type CotizacionInitialData,
  type CotizacionInitialCosto,
} from "@/features/cotizacion/domain/mappers/cotizacionForm";
import { useConceptosVentaCotizacion } from "@/features/cotizacion/hooks/useConceptosVentaCotizacion";
import { esBorradorSinImportes, monedaDeImportes } from "@/features/cotizacion/domain/cotizacionSinImportes";
import { prepararCostosConOrigen } from "@/features/cotizacion/domain/sincronizarVentasConCostos";
import { useCotizacionPL } from "@/features/cotizacion/hooks/useCotizacionPL";
import { useInvalidarTarifaAutomatica } from "./useInvalidarTarifaAutomatica";
import { useCambiarTipoEmbarque } from "./useCambiarTipoEmbarque";
import type { DesajusteCostos } from "@/features/cotizacion/domain/costosAutoGenerados";
import { useCotizacionWizardSteps } from "@/features/cotizacion/hooks/wizard/useCotizacionWizardSteps";
import { useCostosOrigenConfirmado } from "./useCostosOrigenConfirmado";
import { useCotizacionUpdateGuard } from "@/features/cotizacion/hooks/wizard/useCotizacionUpdateGuard";

// Re-exports para preservar la API pública existente
;
export type { CotizacionFormValues } from "@/features/cotizacion/domain/mappers/cotizacionForm";

// ────────── Types ──────────
interface ToastFn {
  (opts: { title: string; description?: string; variant?: "destructive" | "default" }): void;
}

interface Mutations {
  crearCotizacion: { mutateAsync: (d: CreateCotizacionInput) => Promise<CotizacionRow>; isPending: boolean };
  updateCotizacion: { mutateAsync: (d: { id: string; data: Partial<CreateCotizacionInput> & Record<string, unknown> }) => Promise<unknown>; isPending: boolean };
  upsertCostos: {
    mutateAsync: (d: {
      cotizacionId: string;
      costos: CostoCotizacion[];
      expectedUpdatedAt?: string | null;
      // v13.823.169: sello de la escritura propia; la fotografía posterior va
      // aparte (`snapshot`) y no autoriza capturas viejas.
    }) => Promise<{ updatedAt: string | null }>;
    isPending: boolean;
  };
  registrarActividad: { mutate: (d: { accion: string; modulo: string; entidad_id?: string | null; entidad_nombre?: string; detalles?: Record<string, unknown> }) => void };
}

interface HookDeps {
  navigate: NavigateFunction;
  toast: ToastFn;
  userEmail: string;
  clientes: { id: string; nombre: string }[];
  mutations: Mutations;
  initialData?: CotizacionInitialData;
  initialCostos?: CotizacionInitialCosto[];
  /** v13.293.0 (P0): callback opcional para mostrar success dialog en vez de navegar. */
  onFinalized?: (cotizacionId: string) => void;
}

/** 13.823.281: TC persistido → estado inicial (sólo valores positivos válidos). */
function tcInicial(valor: number | null | undefined): number | null {
  const n = Number(valor ?? 0);
  return Number.isFinite(n) && n > 0 ? n : null;
}


/**
 * Orquestador del wizard de cotización.
 * Combina form-state + cálculos + handlers de pasos (delegados a useCotizacionWizardSteps).
 */
export function useCotizacionWizardForm({ navigate, toast, userEmail, clientes, mutations, initialData, initialCostos, onFinalized }: HookDeps) {
  const { crearCotizacion, updateCotizacion, upsertCostos } = mutations;
  const isEditMode = !!initialData;

  // N-06 (QA r2): todas las escrituras del wizard viajan con el `updated_at`
  // leído al abrir la cotización; si otra sesión la modificó, el guardado se
  // rechaza con LC_CONFLICTO_CONCURRENCIA en vez de pisar cambios ajenos.
  // v13.823.15: al CREAR también se siembra el sello con el `updated_at` de la
  // fila nueva; sin eso el segundo guardado del mismo usuario daba un conflicto
  // falso (la base firma la fila al insertarla).
  const updateGuardado = useCotizacionUpdateGuard(updateCotizacion, initialData?.updated_at, crearCotizacion);
  const costosGuardados = useCostosOrigenConfirmado(upsertCostos, initialCostos);
  const mutationsGuardadas = {
    ...mutations,
    updateCotizacion: updateGuardado,
    upsertCostos: costosGuardados.mutation,
    crearCotizacion: updateGuardado.crearCotizacion ?? crearCotizacion,
  };


  const form = useForm<CotizacionFormValues>({
    defaultValues: buildCotizacionDefaultValues(initialData),
  });

  const initialConceptosVenta = initialData?.conceptos_venta as ConceptoVentaCotizacion[] | undefined;
  const initialUSD = initialConceptosVenta?.filter(c => c.moneda === "USD") ?? [];
  const initialMXN = initialConceptosVenta?.filter(c => c.moneda === "MXN") ?? [];

  const initialCostosLocales: FilaCostoLocal[] = buildCotizacionInitialCostos(initialCostos);

  const [cotizacionId, setCotizacionId] = useState<string | null>(initialData?.id ?? null);
  const [currentStep, setCurrentStep] = useState(1);
  const [msdsFile, setMsdsFile] = useState<File | null>(null);
  const [costosInternos, setCostosState] = useState<FilaCostoLocal[]>(() => prepararCostosConOrigen(initialCostosLocales, initialConceptosVenta ?? []));
  const setCostosInternos = useCallback((update: SetStateAction<FilaCostoLocal[]>) => {
    setCostosState(prev => (typeof update === "function" ? update(prev) : update)
      .map(c => c.origen_venta_id ? c : { ...c, origen_venta_id: crypto.randomUUID() }));
  }, []);
  const [costosPreLlenados, setCostosPreLlenados] = useState(isEditMode);
  // Q2/Q6 (v13.823.396): el Paso 2 reporta aquí si sus costos automáticos
  // quedaron desactualizados respecto al Paso 1; bloquea "Siguiente".
  const [costosDesajuste, setCostosDesajuste] = useState<DesajusteCostos | null>(null);
  // 13.823.281: TC USD/MXN de la cotización. Vive fuera del form porque sólo
  // afecta el subtotal del encabezado en cotizaciones mixtas (no es un dato de
  // los datos generales ni participa en el autosave del paso 1).
  const [tipoCambioUsd, setTipoCambioUsd] = useState<number | null>(
    tcInicial(initialData?.tipo_cambio_usd),
  );

  const conceptos = useConceptosVentaCotizacion({ initialUSD, initialMXN });
  const {
    conceptosUSD, conceptosMXN, setConceptosUSD, setConceptosMXN,
    actualizarConcepto, agregarConcepto, agregarConceptoPrefill, eliminarConcepto,
    totalUSD, subtotalMXN, ivaMXN, totalMXN, tasaIva,
  } = conceptos;

  const { costosUSD: costosUSDFiltered, costosMXN: costosMXNFiltered, plUSD, plMXN } = useCotizacionPL(costosInternos);

  const modo = form.watch("modo");
  const clienteId = form.watch("clienteId");
  const esMaritimo = modo === "Marítimo";
  const esAereo = modo === "Aéreo";
  const clienteSeleccionado = clientes.find(c => c.id === clienteId);

  const handleCambiarTipoEmbarque = useCambiarTipoEmbarque({ form, setCostosInternos, setMsdsFile });

  // Q3/Q5 (v13.823.396): rompe el vínculo de tarifa cuando el tipo de
  // contenedor o el Incoterm la vuelven inaplicable.
  useInvalidarTarifaAutomatica({ form, setCostosInternos });

  const buildPaso1Data = useCallback(() => {
    // A1/A7 (v13.823.153): sólo un borrador sin importes REALES puede adoptar la
    // moneda del CRM. Antes se usaba `length === 0`, pero el formulario siembra
    // una fila vacía USD y otra MXN, así que un borrador vacío nunca adoptaba la
    // moneda y el vínculo con una oportunidad en MXN fallaba siempre.
    const sinImportes = esBorradorSinImportes(conceptosUSD, conceptosMXN, costosInternos);
    // VF (13.823.198): al crear, el encabezado nunca puede quedarse sin moneda
    // (el schema la exige); se toma la moneda de los importes ya capturados.
    return buildPaso1Mapper(form.getValues(), clientes, userEmail, sinImportes, {
      esNuevo: !cotizacionId,
      monedaImportes: monedaDeImportes(conceptosUSD, conceptosMXN, costosInternos),
    });
  }, [form, clientes, userEmail, conceptosUSD, conceptosMXN, costosInternos, cotizacionId]);

  // ── Handlers de navegación del wizard (hook dedicado) ──
  const { getCostosSincronizados, restaurarCostosSincronizados, handleSiguiente, handleGuardar, handleBack, handleCotizarSinDesglose, vinculoCrmError, vinculoCrmConfirmado, limpiarVinculoCrmError } = useCotizacionWizardSteps({
    form, toast, navigate, isEditMode, estadoInicial: initialData?.estado ?? null,
    cotizacionId, setCotizacionId,
    currentStep, setCurrentStep,
    msdsFile, costosInternos, costosDesajuste, costosPreLlenados, setCostosPreLlenados,
    origenesCostosConfirmados: costosGuardados.origenes,
    conceptosUSD, conceptosMXN, setConceptosUSD, setConceptosMXN,
    totalUSD, tasaIva, tipoCambioUsd, buildPaso1Data,
    mutations: mutationsGuardadas, onFinalized,
  });

  const isPending = crearCotizacion.isPending || updateCotizacion.isPending || upsertCostos.isPending;

  return {
    form,
    /** Sólo para textos de UI (crear vs. editar); no altera el guardado. */
    isEditMode,
    currentStep, setCurrentStep, cotizacionId, setCotizacionId,

    costosInternos, setCostosInternos, costosPreLlenados, isPending,
    costosDesajuste, setCostosDesajuste,
    origenesCostosConfirmados: costosGuardados.origenes,
    msdsFile, setMsdsFile,
    esMaritimo, esAereo, clienteSeleccionado,
    handleCambiarTipoEmbarque,
    conceptosUSD, conceptosMXN, setConceptosUSD, setConceptosMXN,
    actualizarConcepto, agregarConcepto, agregarConceptoPrefill, eliminarConcepto,
    totalUSD, subtotalMXN, ivaMXN, totalMXN, tasaIva,
    tipoCambioUsd, setTipoCambioUsd,
    plUSD, plMXN,
    costosUSD: costosUSDFiltered,
    costosMXN: costosMXNFiltered,
    getCostosSincronizados, restaurarCostosSincronizados,
    handleSiguiente, handleGuardar, handleBack, handleCotizarSinDesglose,
    /** v13.823.69: sello optimista vigente (lo persiste el borrador). */
    selloActual: updateGuardado.selloActual,
    /** v13.823.69: siembra el sello canónico al restaurar un borrador. */
    resincronizarSello: updateGuardado.resincronizarSello,
    vinculoCrmError, vinculoCrmConfirmado, limpiarVinculoCrmError,
  };
}
