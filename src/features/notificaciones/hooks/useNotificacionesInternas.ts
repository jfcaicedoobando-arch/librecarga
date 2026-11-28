/**
 * v13.312.20 — Ola 1 · item 3: mutaciones internas migradas a
 * `useMutationWithFeedback` (estandariza invalidación + `notifyError`).
 */
import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/lib/contexts/AuthContext";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import {
  fetchNotificaciones,
  marcarLeida as svcMarcarLeida,
  marcarTodasLeidas as svcMarcarTodas,
  subscribeNotificaciones,
  type NotificacionInterna,
} from "@/features/notificaciones/services";
import { useMutationWithFeedback } from "@/hooks/shared";
import { queryKeys } from "@/lib/query";

export type { NotificacionInterna };

export function useNotificacionesInternas() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { organizationId } = useOrgActiva();
  const userId = user?.id ?? null;

  const query = useQuery({
    queryKey: queryKeys.notificaciones.internas(userId, organizationId),
    queryFn: () => (userId ? fetchNotificaciones(userId, organizationId) : Promise.resolve([])),
    enabled: !!userId,
    staleTime: 30_000,
  });

  // Realtime: refrescar al recibir cambios
  useEffect(() => {
    if (!userId) return;
    const unsubscribe = subscribeNotificaciones(userId, () => {
      qc.invalidateQueries({ queryKey: queryKeys.notificaciones.internas(userId, organizationId) });
    });
    return unsubscribe;
  }, [qc, userId, organizationId]);

  const marcarLeidaMut = useMutationWithFeedback({
    mutationFn: svcMarcarLeida,
    invalidate: queryKeys.notificaciones.internas(userId, organizationId),
    errorTitle: "Error al marcar notificación",
    errorMethod: "MARK_INTERNAL_NOTIF_READ",
  });

  const marcarTodasMut = useMutationWithFeedback({
    mutationFn: () => (userId ? svcMarcarTodas(userId, organizationId) : Promise.resolve()),
    invalidate: queryKeys.notificaciones.internas(userId, organizationId),
    errorTitle: "Error al marcar notificaciones",
    errorMethod: "MARK_ALL_INTERNAL_NOTIF_READ",
  });

  const noLeidas = (query.data ?? []).filter((n) => !n.leida).length;

  return {
    notificaciones: query.data ?? [],
    isLoading: query.isLoading,
    isSuccess: query.isSuccess,
    isError: query.isError,
    isFetching: query.isFetching,
    refetch: query.refetch,
    noLeidas,
    marcarLeida: marcarLeidaMut.mutate,
    marcarTodasLeidas: marcarTodasMut.mutate,
    marcandoTodasLeidas: marcarTodasMut.isPending,
  };
}
