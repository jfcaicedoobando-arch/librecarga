/**
 * Lectura y edición de la organización a nivel super admin.
 */
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import {
  fetchAdminOrganization,
  establecerOrganizacionActiva,
  updateAdminOrganization,
  deleteOrganization,
} from "@/features/admin/services";
import { useNavigate } from "react-router";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";

import { getErrorMessage } from "@/lib/errors";
export function useAdminOrgInfo(id: string | undefined) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [editing, setEditing] = useState(false);
  const [editNombre, setEditNombre] = useState("");
  const [editRfc, setEditRfc] = useState("");
  const [editPlan, setEditPlan] = useState("");

  const { data: org, isLoading, isError, refetch } = useQuery({
    queryKey: queryKeys.admin.org(id!),
    queryFn: () => fetchAdminOrganization(id!),
    enabled: !!id,
  });

  useEffect(() => {
    if (org) {
      setEditNombre(org.nombre);
      setEditRfc(org.rfc ?? "");
      setEditPlan(org.plan ?? "basic");
    }
  }, [org]);

  const updateOrg = useMutation({
    mutationFn: (payload: { nombre: string; rfc: string; plan: string }) =>
      updateAdminOrganization(id!, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.org(id!) });
      // M9: si la org editada es la del propio usuario, su contexto de auth
      // (nombre en sidebar/header) se revalida al instante, no en 60s.
      void queryClient.invalidateQueries({ queryKey: queryKeys.auth.userContextAll });
      notifySuccess(undefined, { title: "Organización actualizada" });
      setEditing(false);
    },
    onError: (error: Error) => {
      notifyError(undefined, { title: "No se pudo actualizar la organización", description: getErrorMessage(error),
        error, method: "UPDATE_ORGANIZATION", context: { organizationId: id } });
    },
  });

  const toggleActivo = useMutation({
    mutationFn: (activo: boolean) => establecerOrganizacionActiva(id!, activo),
    onSuccess: (_, activo) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.org(id!) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.auth.userContextAll });
      notifySuccess(undefined, { title: activo ? "Organización activada" : "Organización desactivada" });
    },
    onError: (error: Error) => {
      notifyError(undefined, { title: "No se pudo cambiar el estado de la organización", description: getErrorMessage(error),
        error, method: "TOGGLE_ORGANIZATION_ACTIVE", context: { organizationId: id } });
    },
  });

  const deleteOrg = useMutation({
    mutationFn: () => deleteOrganization(id!),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.admin.organizations });
      notifySuccess(undefined, { title: "Organización eliminada" });
      navigate("/admin/organizaciones");
    },
    onError: (error: Error) => {
      notifyError(undefined, { title: "No se pudo eliminar la organización", description: getErrorMessage(error),
        error, method: "DELETE_ORGANIZATION", context: { organizationId: id } });
    },
  });

  const cancelEditing = () => {
    setEditing(false);
    if (org) {
      setEditNombre(org.nombre);
      setEditRfc(org.rfc ?? "");
      setEditPlan(org.plan ?? "basic");
    }
  };

  const saveEditing = () =>
    updateOrg.mutate({ nombre: editNombre.trim(), rfc: editRfc.trim(), plan: editPlan });

  return {
    org,
    isLoading, isError, refetch,
    editing, setEditing,
    editNombre, setEditNombre,
    editRfc, setEditRfc,
    editPlan, setEditPlan,
    updateOrg, toggleActivo, deleteOrg,
    cancelEditing, saveEditing,
  };
}
