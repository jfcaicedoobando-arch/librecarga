/**
 * Handler del Paso 2 del wizard de cotización (extraído de
 * `useCotizacionWizardSteps` para mantenerlo bajo el límite Power-of-10 de
 * 200 líneas).
 */
import { useCallback, useRef, type MutableRefObject } from "react";
import { savePaso2 } from "@/features/cotizacion/services";
import { getErrorMessage } from "@/lib/errors";
import { esConflictoConcurrencia } from "@/lib/errors/concurrencia";
import { notifyError } from "@/lib/ui/appFeedback";
import { validarPaso2, sincronizarConceptosPaso2 } from "./paso2Helpers";
import type { WizardStepsDeps as Deps } from "./wizardStepsTypes";

interface Paso2Deps {
  conceptosUSD: Deps["conceptosUSD"];
  conceptosMXN: Deps["conceptosMXN"];
  costosAnteriores: MutableRefObject<Deps["costosInternos"]>;
  cotizacionId: Deps["cotizacionId"];
  costosInternos: Deps["costosInternos"];
  costosDesajuste: Deps["costosDesajuste"];
  costosPreLlenados: Deps["costosPreLlenados"];
  setCostosPreLlenados: Deps["setCostosPreLlenados"];
  origenesCostosConfirmados?: Deps["origenesCostosConfirmados"];
  setConceptosUSD: Deps["setConceptosUSD"];
  setConceptosMXN: Deps["setConceptosMXN"];
  setCurrentStep: Deps["setCurrentStep"];
  tasaIva: Deps["tasaIva"];
  updateCotizacion: Deps["mutations"]["updateCotizacion"];
  upsertCostos: Deps["mutations"]["upsertCostos"];
  lastCostosHash: MutableRefObject<string | null>;
}

function costosSinCambiosPaso2(
  costosInternos: Deps["costosInternos"],
  costosAnteriores: Deps["costosInternos"],
  lastHash: string | null,
  confirmados?: ReadonlySet<string>,
): boolean {
  if (lastHash === null) return false;
  const haySinConfirmar = confirmados
    ? costosInternos.some((c) => Boolean(c.concepto.trim() && c.origen_venta_id && !confirmados.has(c.origen_venta_id)))
    : false;
  return !haySinConfirmar && JSON.stringify(costosInternos) === JSON.stringify(costosAnteriores);
}

export function usePaso2Handler({
  cotizacionId, costosInternos, costosDesajuste, costosPreLlenados, setCostosPreLlenados, origenesCostosConfirmados,
  conceptosUSD, conceptosMXN, costosAnteriores,
  setConceptosUSD, setConceptosMXN, setCurrentStep, tasaIva,
  updateCotizacion, upsertCostos, lastCostosHash,
}: Paso2Deps) {
  const enCursoRef = useRef(false);
  return useCallback(async () => {
    if (enCursoRef.current) return;
    enCursoRef.current = true;
    try {
      // Race-fix + B-081: reglas de validez del paso 2 (EC-4) en `validarPaso2`.
      if (!validarPaso2(costosInternos, costosDesajuste ?? null)) return;

      const sinCambios = costosSinCambiosPaso2(
        costosInternos, costosAnteriores.current, lastCostosHash.current, origenesCostosConfirmados,
      );

      if (cotizacionId && !sinCambios) {
        // Falla cerrada: sin sello local no se intenta guardar ni se avanza.
        const selloPaso2 = updateCotizacion.selloActual?.() ?? null;
        if (costosInternos.length > 0 && !selloPaso2) {
          notifyError(undefined, {
            title: "No se puede guardar sin la versión actual",
            description:
              "Tus costos capturados se conservan. Recarga los datos de la cotización y vuelve a intentar; nada se guardó encima.",
          });
          return;
        }
        // v13.823.69: el paso 2 viaja con el mismo sello optimista que el resto
        // del wizard; la RPC reemplaza los costos sólo si nadie más tocó la
        // cotización y devuelve el sello nuevo para resincronizar.
        const nuevoSello = await savePaso2({
          cotizacionId,
          costosInternos,
          expectedUpdatedAt: selloPaso2,
          mutations: { upsertCostos },
        });
        if (nuevoSello) updateCotizacion.resincronizarSello?.(nuevoSello);
      }

      sincronizarConceptosPaso2({
        conceptosUSD, conceptosMXN, costosAnteriores,
        costosInternos,
        tasaIva,
        lastCostosHash,
        costosPreLlenados,
        setConceptosUSD,
        setConceptosMXN,
        setCostosPreLlenados,
      });
      setCurrentStep(3);
    } catch (e: unknown) {
      // Conflicto: no se borró ni insertó nada en servidor. Conservamos los
      // costos capturados y dejamos al usuario en el paso 2.
      notifyError(undefined, {
        title: esConflictoConcurrencia(e)
          ? "Otra persona actualizó la cotización"
          : "Error al guardar costos",
        description: esConflictoConcurrencia(e)
          ? "Tus cambios locales NO se guardaron. Recarga los datos para ver la versión actual o revisa y vuelve a intentar; nada se guardó encima."
          : getErrorMessage(e),
        error: e,
        method: "SAVE_COSTOS_COTIZACION",
        context: { cotizacionId, paso: 2 },
      });
    } finally {
      enCursoRef.current = false;
    }
  }, [conceptosUSD, conceptosMXN, costosAnteriores, costosInternos, costosDesajuste, cotizacionId, costosPreLlenados, origenesCostosConfirmados, tasaIva, upsertCostos, updateCotizacion, setConceptosUSD, setConceptosMXN, setCostosPreLlenados, setCurrentStep, lastCostosHash]);
}
