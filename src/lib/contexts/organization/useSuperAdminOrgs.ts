import { notifyError } from "@/lib/ui/appFeedback";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getSuperAdminOrg, listActiveOrganizations, setSuperAdminOrg } from "@/services/organization";
import { revokeAuthOperations, syncActiveOrganizationScope } from "@/lib/auth/authOperationScope";
import { clearAllDrafts, clearAllEmbarqueDrafts, clearSessionBrowserState } from "@/lib/auth/clearSessionDrafts";
import { logger } from "@/lib/observability/logger";
import { anunciarCambioOrganizacion, useSincronizarOrganizacion } from "./useSincronizarOrganizacion";
import type { Organization } from "./types";

export function useSuperAdminOrgs(userId: string | null) {
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorOrganizaciones, setError] = useState(false);
  const running = useRef<object | null>(null);
  const mountedFor = useRef<string | null>(null);
  const queryClient = useQueryClient();

  const cargarOrganizaciones = useCallback(async () => {
    if (!userId || running.current) return;
    const request = {};
    running.current = request;
    setBusy(true);
    setError(false);
    try {
      const [orgList, serverId] = await Promise.all([listActiveOrganizations(), getSuperAdminOrg()]);
      if (running.current !== request) return;
      setOrganizations(orgList);
      setActiveId(orgList.some((org) => org.id === serverId) ? serverId : null);
    } catch (error) {
      if (running.current !== request) return;
      logger.warn("organization", "Falló la carga de organizaciones del super admin", error);
      setError(true);
    } finally {
      if (running.current === request) {
        running.current = null;
        setLoadedFor(userId);
        setBusy(false);
      }
    }
  }, [userId]);

  useLayoutEffect(() => {
    mountedFor.current = userId;
    setOrganizations([]);
    setActiveId(null);
    setLoadedFor(null);
    setBusy(false);
    setError(false);
    void cargarOrganizaciones();
    return () => {
      mountedFor.current = null;
      running.current = null;
    };
  }, [userId, cargarOrganizaciones]);

  const aplicarConfirmacion = useCallback((confirmado: string | null) => {
    syncActiveOrganizationScope({ userId, organizationId: confirmado });
    clearAllDrafts();
    clearAllEmbarqueDrafts();
    clearSessionBrowserState();
    void queryClient.cancelQueries({ predicate: (q) => q.queryKey[0] !== "auth" });
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "auth" });
    setActiveId(confirmado);
  }, [queryClient, userId]);

  useSincronizarOrganizacion(loadedFor === userId ? activeId : null, busy, aplicarConfirmacion);

  const cambiarTenant = useCallback(async (id: string | null): Promise<boolean> => {
    if (!userId || mountedFor.current !== userId || running.current || loadedFor !== userId) return false;
    if (id === activeId) return true;
    const request = {};
    running.current = request;
    setBusy(true);
    revokeAuthOperations();
    try {
      await setSuperAdminOrg(id);
      if (running.current !== request) return false;
      aplicarConfirmacion(id);
      anunciarCambioOrganizacion();
      return true;
    } catch (error) {
      if (running.current !== request) return false;
      const confirmado = await getSuperAdminOrg().catch(() => undefined);
      if (running.current !== request) return false;
      if (confirmado !== activeId) aplicarConfirmacion(confirmado ?? null);
      if (confirmado === id) {
        anunciarCambioOrganizacion();
        return true;
      }
      if (confirmado === undefined) setError(true);
      notifyError(undefined, { title: "No se pudo confirmar el cambio de organización", error });
      return false;
    } finally {
      if (running.current === request) {
        running.current = null;
        setBusy(false);
      }
    }
  }, [activeId, aplicarConfirmacion, loadedFor, userId]);

  return {
    organizations: loadedFor === userId ? organizations : [],
    activeId: loadedFor === userId ? activeId : null,
    loading: Boolean(userId) && (busy || loadedFor !== userId),
    errorOrganizaciones,
    reintentarCargaOrganizaciones: cargarOrganizaciones,
    cambiarTenant,
  };
}
