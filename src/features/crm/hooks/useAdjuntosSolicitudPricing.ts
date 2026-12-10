import { useLayoutEffect, useRef, useState } from "react";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { crm } from "../queryKeys";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  listarAdjuntos,
  subirAdjunto,
  urlAdjunto,
} from "@/features/crm/services/pricing/adjuntosPricing";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";

export function useUrlAdjuntoPricing(path: string) {
  return useQuery({
    queryKey: crm.adjuntoUrl(path),
    queryFn: () => urlAdjunto(path),
    staleTime: 50 * 60_000,
  });
}

export function useAdjuntosSolicitudPricing(organizationId: string, solicitudId: string, enabled = true) {
  const qc = useQueryClient();
  const { data: adjuntos = [], isLoading, isFetching, refetch, error } = useQuery({
    queryKey: crm.adjuntos(solicitudId),
    queryFn: () => listarAdjuntos(organizationId, solicitudId),
    enabled,
  });
  const [pendientes, setPendientes] = useState<File[]>([]);
  const sesion = useRef<object | null>(null);
  useLayoutEffect(() => {
    sesion.current = {};
    return () => { sesion.current = null; };
  }, [organizationId, solicitudId]);

  const subir = useMutation({
    retry: false,
    mutationFn: async (files: File[]) => {
      const scope = captureAuthOperationScope();
      const activa = sesion.current;
      let i = 0;
      try {
        for (; i < files.length; i++) {
          if (!activa || activa !== sesion.current) return false;
          scope.assertCurrent();
          await subirAdjunto(organizationId, solicitudId, files[i]);
        }
        if (!scope.isCurrent() || activa !== sesion.current) return false;
        setPendientes([]);
        return true;
      } catch (error) {
        if (!scope.isCurrent() || activa !== sesion.current) return false;
        setPendientes(files.slice(i));
        throw error;
      }
    },
    onSuccess: (completo, files) => completo && notifySuccess(undefined, {
      title: files.length === 1 ? "Archivo adjuntado" : `${files.length} archivos adjuntados`,
    }),
    onError: (e) => notifyError(undefined, {
      title: "No se pudo adjuntar el archivo",
      description: e instanceof Error ? e.message : undefined,
      error: e,
      method: "CRM_PRICING_ADJUNTO",
    }),
    onSettled: () => qc.invalidateQueries({ queryKey: crm.adjuntos(solicitudId) }),
  });

  const quitarPendiente = (indice: number) => setPendientes((lista) => lista.filter((_, i) => i !== indice));
  return { adjuntos, isLoading, isFetching, refetch, error, subir, pendientes, quitarPendiente };
}
