import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query';
import {
  fetchUsuariosOrganizacion,
  updateUserRole,
  deleteUserViaEdgeFunction,
  quitarDeOrganizacion,
  enviarResetPassword,
  cambiarAccesoUsuario,
  type UserRow,
} from '@/features/admin/services/usuario';
import type { AppRole } from "@/types/appRole";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { getErrorMessage } from "@/lib/errors";

export type { UserRow };

/**
 * Organización a la que se acota el listado (U-01).
 *
 * A2/C1: el super admin también queda acotado al tenant elegido en el
 * `OrgSwitcher`. Sólo devuelve `null` cuando no hay tenant activo (la consola
 * de plataforma bloquea los módulos operativos en ese estado), para no listar
 * usuarios de todas las organizaciones por accidente.
 */
export function useUsuariosOrgScope(): string | null {
  const { organizationId } = useOrgActiva();
  return organizationId ?? null;
}

export function useUsuarios(opciones?: { enabled?: boolean }) {
  const orgScope = useUsuariosOrgScope();
  return useQuery<UserRow[]>({
    queryKey: queryKeys.usuarios.scope(orgScope),
    queryFn: () => fetchUsuariosOrganizacion(orgScope),
    // P2: sin tenant activo el servicio es fail-closed; no disparamos la query.
    enabled: (opciones?.enabled ?? true) && !!orgScope,
    // Catálogo: cambia rara vez, evitar refetch en cada mount.
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
  });
}

export function useUpdateUserRole() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      userId,
      newRole,
      organizationId,
    }: {
      userId: string;
      newRole: AppRole;
      organizationId?: string | null;
    }) => updateUserRole(userId, newRole, organizationId as string),
    onSuccess: (_d, vars) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.usuarios.all });
      notifySuccess(undefined, { title: `Rol actualizado a ${vars.newRole}` });
    },
    onError: (error: Error) => {
      notifyError(undefined, { title: "No se pudo cambiar rol", description: getErrorMessage(error), error, method: "UPDATE_USER_ROLE" });
    },
  });
}

export function useDeleteUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => deleteUserViaEdgeFunction(userId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.usuarios.all });
      notifySuccess(undefined, { title: "Usuario eliminado" });
    },
    onError: (error: Error) => {
      notifyError(undefined, { title: "No se pudo eliminar usuario", description: getErrorMessage(error), error, method: "DELETE_USER" });
    },
  });
}

/** U-03: quita la membresía sin borrar la cuenta ni el historial. */
export function useQuitarDeOrganizacion() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, organizationId }: { userId: string; organizationId: string }) =>
      quitarDeOrganizacion(userId, organizationId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.usuarios.all });
      notifySuccess(undefined, { title: "Usuario quitado de la organización" });
    },
    onError: (error: Error) => {
      notifyError(undefined, {
        title: "No se pudo quitar al usuario", description: getErrorMessage(error),
        error,
        method: "QUITAR_DE_ORGANIZACION",
      });
    },
  });
}

/** U-03: envía correo de restablecimiento de contraseña. */
export function useResetPasswordUsuario() {
  return useMutation({
    mutationFn: (userId: string) => enviarResetPassword(userId),
    onSuccess: () => {
      notifySuccess(undefined, { title: "Correo de restablecimiento enviado" });
    },
    onError: (error: Error) => {
      notifyError(undefined, {
        title: "No se pudo enviar el correo", description: getErrorMessage(error),
        error,
        method: "RESET_PASSWORD_USUARIO",
      });
    },
  });
}

/** Desactiva o reactiva el acceso de un usuario (sin borrar su cuenta). */
export function useCambiarAccesoUsuario() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, activo }: { userId: string; activo: boolean }) => cambiarAccesoUsuario(userId, activo),
    onSuccess: (_, { activo }) => {
      void qc.invalidateQueries({ queryKey: queryKeys.usuarios.all });
      notifySuccess(undefined, { title: activo ? "Usuario reactivado" : "Usuario desactivado" });
    },
    onError: (error: Error) => {
      notifyError(undefined, {
        title: "No se pudo cambiar el acceso", description: getErrorMessage(error),
        error, method: "CAMBIAR_ACCESO_USUARIO",
      });
    },
  });
}
