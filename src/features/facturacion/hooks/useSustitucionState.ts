/**
 * Hook: estado del wizard de sustitución CFDI.
 * Encapsula: paso actual, id de la sustituta, consulta de estado de la
 * sustituta, restauración desde sessionStorage, y auto-reset si el borrador
 * fue eliminado externamente.
 */
import { sustitutaListaParaCierre } from "../domain/sustitucionCfdi";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { notifyInfo } from "@/lib/ui/appFeedback";
import { fetchSustitutaEstado, type SustitutaEstado } from "@/features/facturacion/services/sustitucionEstado";
import { facturacion as facturacionKeys } from "@/features/facturacion/queryKeys";
import { clearPersisted, readPersisted } from "@/features/facturacion/services/sustitucionPersistence";

export type Step = "intro" | "confirmar";

type SustitutaData = SustitutaEstado;

export function useSustitucionState(facturaId: string | null, open: boolean, vinculadaId?: string | null) {
  const [pasoLocal, setStep] = useState<Step>("intro");
  const [idLocal, setNuevaId] = useState<string | null>(null);
  // El enlace del detalle prevalece sobre una sesión antigua o de otra pestaña.
  const nuevaId = vinculadaId ?? idLocal;
  const step: Step = vinculadaId ? "confirmar" : pasoLocal;

  const sustitutaQuery = useQuery<SustitutaData | null>({
    queryKey: facturacionKeys.sustitutaEstado(nuevaId),
    enabled: !!nuevaId && open,
    // Al reabrir el diálogo siempre reconsultamos: la sustituta pudo timbrarse
    // en otra pestaña o desde el detalle mientras el diálogo estaba cerrado.
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    staleTime: 0,
    queryFn: () => fetchSustitutaEstado(nuevaId!),
  });

  // Restaurar progreso al abrir.
  useEffect(() => {
    if (!open || !facturaId || vinculadaId) return;
    const persisted = readPersisted(facturaId);
    if (persisted) {
      setNuevaId(persisted.nuevaId);
      setStep("confirmar");
    } else {
      setNuevaId(null);
      setStep("intro");
    }
  }, [open, facturaId, vinculadaId]);

  // Reset si el borrador fue eliminado externamente.
  useEffect(() => {
    if (vinculadaId || step !== "confirmar" || !nuevaId || sustitutaQuery.isLoading) return;
    if (sustitutaQuery.data === null && facturaId) {
      clearPersisted(facturaId);
      notifyInfo(undefined, { title: "El borrador sustituto ya no existe. Reinicia el proceso." });
      setNuevaId(null);
      setStep("intro");
    }
  }, [vinculadaId, step, nuevaId, sustitutaQuery.data, sustitutaQuery.isLoading, facturaId]);

  const sustitutaTimbrada =
    !sustitutaQuery.isFetching && !sustitutaQuery.isError &&
    sustitutaListaParaCierre(facturaId, nuevaId, sustitutaQuery.data);
  const sustitutaEstadoLabel = sustitutaQuery.data?.estado ?? "…";

  return {
    step, setStep, nuevaId, setNuevaId,
    sustitutaQuery, sustitutaTimbrada, sustitutaEstadoLabel,
  };
}
