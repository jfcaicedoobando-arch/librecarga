/** Autoguardado local de formulario, costos y ventas; TTL/validación en storage. */
import { useEffect, useLayoutEffect, useRef, useCallback, useState } from "react";
import type { UseFormReturn } from "react-hook-form";
import { safeLocalStorage } from "@/lib/browserStorage";
import type { CotizacionFormValues } from "@/features/cotizacion/domain/mappers/cotizacionForm";
import { construirSnapshotCotizacion } from "../../domain/cotizacionDraft";
import { draftTieneContenido } from "./cotizacionDraftContent";
import type { ConceptoVentaCotizacion, FilaCostoLocal } from "@/features/cotizacion/types";
import {
  DEBOUNCE_MS,
  clearDraft,
  draftKey,
  loadDraft,
} from "./cotizacionDraftStorage";

export { clearDraft, draftKey, loadDraft, draftTieneContenido };
interface Params {
  form: UseFormReturn<CotizacionFormValues>;
  userId: string;
  /** EC-6: organización activa; forma parte de la clave del borrador para que
   *  cambiar de tenant no ofrezca restaurar datos de otra organización. */
  organizationId?: string | null;
  /** B-003: se sigue guardando aún después del paso 1 para persistir el
   *  `cotizacionId` en el draft y evitar duplicados al recargar. Sólo se
   *  desactiva en modo edición (initialData presente en el wizard). */
  enabled: boolean;
  /** B-003: id actual del wizard; se persiste en el draft junto con los values. */
  cotizacionId: string | null;
  /** Q-12: paso actual y filas de costos, referenciados vía ref para no
   *  reabrir el `useEffect` de watch en cada cambio (se leen al vuelo). */
  currentStep: number;
  costosInternos: FilaCostoLocal[];
  conceptosUSD?: ConceptoVentaCotizacion[];
  conceptosMXN?: ConceptoVentaCotizacion[];
  tipoCambioUsd?: number | null;
  getCostosSincronizados?: () => FilaCostoLocal[];
  /** v13.823.69: lector del sello optimista vigente de la cotización; se
   *  persiste en el borrador para que al restaurar no se guarde a ciegas. */
  selloActual?: () => string | null;
  /** R-09: mientras se restaura un borrador, el autoguardado se congela para
   *  que el ciclo de autosave no reescriba el draft con los valores por defecto
   *  antes de que RHF termine de aplicar `form.reset`. */
  paused?: boolean;
}

export function useCotizacionDraftAutosave({ form, userId, organizationId = null, enabled, cotizacionId, currentStep, costosInternos, conceptosUSD, conceptosMXN, tipoCambioUsd = null, getCostosSincronizados, selloActual, paused = false }: Params): {
  clear: () => void;
  flush: () => void;
  lastSavedAt: number | null;
  /** M-12: true cuando OTRA pestaña sobrescribió el borrador de este wizard. */
  conflictoExterno: boolean;
  /** M-12: el usuario ya vio el aviso; se reactiva si hay otra escritura externa. */
  descartarConflicto: () => void;
} {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const datos = { cotizacionId, currentStep, costosInternos, conceptosUSD, conceptosMXN, tipoCambioUsd,
    getCostosSincronizados, selloActual, userId, organizationId, paused };
  const actual = useRef(datos);
  const ultimaClave = useRef<string | null>(null);
  useLayoutEffect(() => { actual.current = datos; });
  // M-12 (v14-2): identidad estable de ESTA pestaña; se estampa en cada
  // escritura del draft para que el listener `storage` distinga escrituras
  // propias de las de otra pestaña (antes: last-write-wins silencioso).
  const tabIdRef = useRef<string>(crypto.randomUUID());
  const [conflictoExterno, setConflictoExterno] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);

  const clear = useCallback(() => {
    clearDraft(userId, organizationId);
    setLastSavedAt(null);
  }, [userId, organizationId]);

  const persist = useCallback((values: CotizacionFormValues) => {
    const snapshot = actual.current;
    if (snapshot.paused || !userId || snapshot.userId !== userId || snapshot.organizationId !== organizationId) return;
    const key = draftKey(userId, organizationId);
    const { cotizacionId, currentStep, costosInternos, conceptosUSD, conceptosMXN, tipoCambioUsd } = snapshot;
    if (!cotizacionId && !values.pricingVinculoPendienteId &&
        !draftTieneContenido(values, costosInternos, [...(conceptosUSD ?? []), ...(conceptosMXN ?? [])])) {
      if (ultimaClave.current === key) clearDraft(userId, organizationId);
      setLastSavedAt(null);
      return;
    }
    const savedAt = Date.now();
    const draft = construirSnapshotCotizacion({
      userId, organizationId, cotizacionId, currentStep, costosInternos, conceptosUSD, conceptosMXN,
      tipoCambioUsd, values, savedAt, tabId: tabIdRef.current,
      // El wizard es dueño de la sincronización de tarifas y del sello de servidor.
      costosSincronizados: snapshot.getCostosSincronizados?.(),
      updatedAt: snapshot.selloActual?.() ?? null,
    });
    safeLocalStorage.setItem(key, JSON.stringify(draft));
    ultimaClave.current = key;
    setLastSavedAt(savedAt);
  }, [userId, organizationId]);

  const flush = useCallback(() => {
    if (!enabled) return;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    persist(form.getValues());
  }, [enabled, form, persist]);

  useEffect(() => {
    if (!enabled) return;
    const subscription = form.watch((values, { name }) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      // El ID se registra antes de iniciar la RPC, sin esperar el debounce.
      if (name === "pricingVinculoPendienteId" && values.pricingVinculoPendienteId) {
        persist(form.getValues());
        return;
      }
      timerRef.current = setTimeout(() => persist(form.getValues()), DEBOUNCE_MS);
    });
    return () => {
      subscription.unsubscribe();
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [enabled, form, persist, userId]);

  // Cambios de paso, costos, ventas y TC son estado fuera de RHF
  // (`form.watch` no los ve) — se escriben de inmediato para no perderlos.
  useEffect(() => {
    if (!enabled) return;
    persist(form.getValues());
  }, [enabled, form, currentStep, costosInternos, conceptosUSD, conceptosMXN, tipoCambioUsd, paused, persist]);

  // B-003: al cambiar el `cotizacionId` (transición paso 1 → 2), escribimos
  // inmediatamente para no perderlo si el usuario recarga en ese momento.
  useEffect(() => {
    if (!enabled || !cotizacionId) return;
    persist(form.getValues());
  }, [enabled, form, cotizacionId, persist]);

  // M-12 (v14-2): el evento `storage` sólo se dispara en las OTRAS pestañas,
  // así que si el draft cambió y su `tabId` no es el nuestro, otra pestaña
  // está capturando el mismo wizard: avisamos para que el usuario decida en
  // cuál seguir (antes: el último en escribir ganaba en silencio).
  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    const key = draftKey(userId, organizationId);
    const onStorage = (e: StorageEvent) => {
      if (e.key !== key || !e.newValue) return;
      try {
        const parsed: unknown = JSON.parse(e.newValue);
        const tabAjena =
          parsed && typeof parsed === "object" &&
          (parsed as { tabId?: unknown }).tabId !== tabIdRef.current;
        if (tabAjena) setConflictoExterno(true);
      } catch {
        // JSON ajeno/corrupto: no es conflicto accionable.
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [enabled, userId, organizationId]);

  const descartarConflicto = useCallback(() => setConflictoExterno(false), []);

  return { clear, flush, lastSavedAt, conflictoExterno, descartarConflicto };
}
