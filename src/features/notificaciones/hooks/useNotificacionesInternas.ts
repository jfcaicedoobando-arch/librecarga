/**
 * v13.312.20 — Ola 1 · item 3: mutaciones internas migradas a
 * `useMutationWithFeedback` (estandariza invalidación + `notifyError`).
 */
import { useEffect } from "react";
import { useBandejaAvisos } from "@/hooks/shared/useBandejaAvisos";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/lib/contexts/AuthContext";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { contarNoLeidas } from "../services/notificacionesInternas";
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

export function useNotificacionesInternas(open = true) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { organizationId } = useOrgActiva();
  const userId = user?.id ?? null;

  const query = useBandejaAvisos({
    key: queryKeys.notificaciones.internas(userId, organizationId),
    contar: () => userId ? contarNoLeidas(userId, organizationId) : Promise.resolve(0),
    leer: (pagina) => userId ? fetchNotificaciones(userId, organizationId, pagina) : Promise.resolve([]),
    enabled: !!userId,
    open,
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

  return {
    ...query,
    notificaciones: query.data ?? [],
    marcarLeida: marcarLeidaMut.mutate,
    marcarTodasLeidas: marcarTodasMut.mutate,
    marcandoTodasLeidas: marcarTodasMut.isPending,
  };
}
