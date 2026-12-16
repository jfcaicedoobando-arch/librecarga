/**
 * Tipos y utilidades puras del wizard de cotización.
 * Extraído de `useCotizacionWizardSteps.ts` para mantener ambos archivos
 * bajo 200 líneas (Power-of-10).
 */
import type { UseFormReturn } from "react-hook-form";
import type { NavigateFunction } from "react-router";
import type { CostoCotizacion } from "@/features/cotizacion/hooks/useCotizacionCostos";
import type {
  CreateCotizacionInput,
  CotizacionRow,
  ConceptoVentaCotizacion,
} from "@/features/cotizacion/hooks/useCotizaciones";
import type { FilaCostoLocal } from "@/features/cotizacion/types";
import type { CotizacionFormValues } from "@/features/cotizacion/domain/mappers/cotizacionForm";
import type { DesajusteCostos } from "@/features/cotizacion/domain/costosAutoGenerados";

/**
 * Firma estable de las filas de costos internos usadas para decidir cuándo
 * regenerar los conceptos de venta del paso 3. Solo campos que impactan el
 * output de `buildConceptosFromCostos`.
 */
export function firmaCostos(costos: FilaCostoLocal[]): string {
  return JSON.stringify(
    costos.map(c => ({
      id: c.origen_venta_id,
      pendiente: c.venta_vinculo_pendiente,
      c: c.concepto,
      m: c.moneda,
      u: c.unidad_medida,
      q: c.cantidad,
      p: c.precio_venta,
      n: c.notas,
      clave: c.clave_sat,
      tratamiento: c.tipo_iva,
      iva: c.aplica_iva,
      tasa: c.tasa_iva_aplicada,
    })),
  );
}

export interface ToastFn {
  (opts: { title: string; description?: string; variant?: "destructive" | "default" }): void;
}

export interface StepMutations {
  crearCotizacion: { mutateAsync: (d: CreateCotizacionInput) => Promise<CotizacionRow>; isPending: boolean };
  updateCotizacion: {
    mutateAsync: (d: { id: string; data: Partial<CreateCotizacionInput> & Record<string, unknown> }) => Promise<unknown>;
    isPending: boolean;
    /** P0: refresca el sello optimista tras el vínculo CRM. */
    resincronizarSello?: (sello: string | null) => void;
    /** v13.823.69: sello vigente, para que el paso 2 viaje con el mismo candado. */
    selloActual?: () => string | null;
  };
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

export interface WizardStepsDeps {
  form: UseFormReturn<CotizacionFormValues>;
  toast: ToastFn;
  navigate: NavigateFunction;
  isEditMode: boolean;
  /** Estado con el que se abrió el wizard (P0-1 R5: `Solicitada` pasa a `Borrador`). */
  estadoInicial?: string | null;
  cotizacionId: string | null;
  setCotizacionId: (id: string) => void;
  currentStep: number;
  setCurrentStep: (step: number | ((p: number) => number)) => void;
  msdsFile: File | null;
  costosInternos: FilaCostoLocal[];
  /**
   * Q2/Q6 (v13.823.396): desajuste vigente entre los costos auto-generados y el
   * Paso 1 (cantidad de contenedores o entradas del flete LCL). Bloquea avanzar
   * hasta que el usuario recalcule explícitamente.
   */
  costosDesajuste?: DesajusteCostos | null;
  costosPreLlenados: boolean;
  setCostosPreLlenados: (v: boolean) => void;
  origenesCostosConfirmados?: ReadonlySet<string>;
  conceptosUSD: ConceptoVentaCotizacion[];
  conceptosMXN: ConceptoVentaCotizacion[];
  setConceptosUSD: (c: ConceptoVentaCotizacion[]) => void;
  setConceptosMXN: (c: ConceptoVentaCotizacion[]) => void;
  totalUSD: number;
  tasaIva: number;
  /** 13.823.281: TC USD/MXN de la cotización (mezcla USD+MXN en el paso 3). */
  tipoCambioUsd?: number | null;
  buildPaso1Data: () => Record<string, unknown>;
  mutations: StepMutations;
  /** v13.293.0 (P0): si se pasa, se llama en lugar de navegar tras guardar. */
  onFinalized?: (cotizacionId: string) => void;
}
