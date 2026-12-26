import { useEffect, useMemo, useRef, useState } from "react";
import { pluralizar } from "@/lib/format/pluralizar";
import { useDebouncedValue } from "@/lib/hooks";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/formatters";
import { ChangeRoleCell, EstadoInvitacionCell, UsuarioCell } from "./usuariosCells";
import { UsuarioRowActionsCell } from "./UsuarioRowActionsCell";
import { useUsuarios, useUsuariosOrgScope } from "@/features/admin/hooks/usuario";
import { useAuth } from "@/lib/contexts/AuthContext";
import { reportCaughtError } from "@/lib/observability/reportCaughtError";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { AlertTriangle, SearchX } from "lucide-react";
import { UNRESOLVED_EMAIL, directorioUsuariosFallo } from "@/features/admin/services/usuario";
import { useUsuarioColumns } from "./usuariosColumns";
import { UsuariosToolbar } from "./UsuariosToolbar";
import { UsuariosInternosDialogs } from "./UsuariosInternosDialogs";
import { useUsuariosInternosAcciones } from "./useUsuariosInternosAcciones";
import { TODOS, filtrarUsuarios, hayFiltrosActivos } from "./usuariosInternosFiltros";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";

export function UsuariosInternosTab() {
  const acciones = useUsuariosInternosAcciones();
  const { targets } = acciones;
  const [busqueda, setBusqueda] = useState("");
  const busquedaDebounced = useDebouncedValue(busqueda.trim().toLowerCase(), 200);
  const [filtroRol, setFiltroRol] = useState<string>(TODOS);
  const [filtroEstado, setFiltroEstado] = useState<string>(TODOS);
  const { user } = useAuth();
  const orgScope = useUsuariosOrgScope();
  const { data: users = [], isLoading, isError, refetch, isFetching } = useUsuarios();
  const reportedRef = useRef(false);

  // P-09: si la edge function `user-management` falla, los correos quedan como
  // placeholder. Mostramos un banner persistente con reintento y lo reportamos
  // a Sentry una sola vez.
  const correosNoResueltos = useMemo(
    () => users.filter((u) => u.email === UNRESOLVED_EMAIL).length,
    [users],
  );

  useEffect(() => {
    if (isLoading || reportedRef.current || correosNoResueltos === 0) return;
    reportedRef.current = true;
    if (directorioUsuariosFallo(users)) return;
    reportCaughtError(
      new Error("user-management: correos sin resolver"),
      { feature: "admin_usuarios", op: "list_emails" },
      { correosNoResueltos, total: users.length },
    );
  }, [correosNoResueltos, isLoading, users]);

  const filtros = useMemo(
    () => ({ busqueda: busquedaDebounced, rol: filtroRol, estado: filtroEstado }),
    [busquedaDebounced, filtroRol, filtroEstado],
  );
  const usuariosFiltrados = useMemo(() => filtrarUsuarios(users, filtros), [users, filtros]);

  // VB-16: el contador muestra usuarios activos (accionable) en vez del
  // número de roles distintos presentes.
  const activos = useMemo(
    () => users.filter((u) => u.estado === "activo").length,
    [users],
  );

  const columns = useUsuarioColumns({
    currentUserId: user?.id,
    onPendingRole: (u, newRole) => targets.setPendingRole({ user: u, newRole }),
    // U-01: sin organización activa (super_admin) mostramos a qué org pertenece.
    mostrarOrganizacion: !orgScope,
    acciones: {
      onResetPassword: acciones.setResetTarget,
      onQuitarDeOrg: targets.setQuitarTarget,
      onDelete: targets.setDeleteTarget,
      onCambiarAcceso: acciones.onCambiarAcceso,
    },
  });

  return (
    <div className="space-y-4">
      <UsuariosInternosDialogs
        eliminar={{
          target: targets.deleteTarget,
          onTargetChange: targets.setDeleteTarget,
          onConfirm: acciones.onDelete,
          isPending: acciones.deletePending,
        }}
        quitar={{
          target: targets.quitarTarget,
          onTargetChange: targets.setQuitarTarget,
          onConfirm: acciones.onQuitar,
          isPending: acciones.quitarPending,
        }}
        desactivar={{
          target: acciones.desactivarTarget,
          onTargetChange: acciones.setDesactivarTarget,
          onConfirm: acciones.onDesactivar,
          isPending: acciones.desactivarPending,
        }}
        reset={{
          target: acciones.resetTarget,
          onTargetChange: acciones.setResetTarget,
          onConfirm: acciones.onReset,
          isPending: acciones.resetPending,
        }}
        rol={{
          pending: targets.pendingRole,
          onConfirm: acciones.onConfirmRole,
          onCancel: () => targets.setPendingRole(null),
          isPending: acciones.rolePending,
        }}
      />

      {correosNoResueltos > 0 ? (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" aria-hidden />
          <AlertTitle>No se pudieron cargar los correos</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-3">
            <span>
              {pluralizar(correosNoResueltos, "usuario")} sin correo visible porque el servicio de
              autenticación no respondió.
            </span>
            <Button size="sm" variant="outline" onClick={() => void refetch()} disabled={isFetching}>
              Reintentar
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      <UsuariosToolbar
        busqueda={busqueda}
        onBusquedaChange={setBusqueda}
        filtroRol={filtroRol}
        onFiltroRolChange={setFiltroRol}
        filtroEstado={filtroEstado}
        onFiltroEstadoChange={setFiltroEstado}
        totalFiltrados={usuariosFiltrados.length}
        total={users.length}
        activos={activos}
      />

      <div className="rounded-md border">
        <ResponsiveDataTable
          columns={columns}
          data={usuariosFiltrados}
          isLoading={isLoading}
          isError={isError}
          onRetry={() => void refetch()}
          emptyState={hayFiltrosActivos(filtros) ? (
            <EmptyStateInline
              icon={SearchX}
              message="Ningún usuario coincide con los filtros aplicados."
              action={{
                label: "Limpiar filtros",
                onClick: () => { setBusqueda(""); setFiltroRol(TODOS); setFiltroEstado(TODOS); },
              }}
            />
          ) : undefined}
          emptyMessage="No hay usuarios registrados."
          rowKey={(u) => u.user_id}
          density={TABLE_DENSITY.listado}
          tableClassName="w-full"
          initialSort={{ key: "role", dir: "asc" }}
          mobileCard={(u) => {
            const isSelf = u.user_id === user?.id;
            return (
              <div className="space-y-2 text-body-sm">
                <div className="flex items-start justify-between gap-2">
                  <UsuarioCell user={u} isSelf={isSelf} />
                  {!isSelf && (
                    <UsuarioRowActionsCell
                      user={u}
                      acciones={{
                        onResetPassword: acciones.setResetTarget,
                        onQuitarDeOrg: targets.setQuitarTarget,
                        onDelete: targets.setDeleteTarget,
                        onCambiarAcceso: acciones.onCambiarAcceso,
                      }}
                    />
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <EstadoInvitacionCell estado={u.estado} />
                  {!orgScope && <Badge variant="outline" className="font-normal">{u.organizacion_nombre}</Badge>}
                  <span className="ml-auto text-label text-muted-foreground tabular-nums">{formatDate(u.created_at)}</span>
                </div>
                <ChangeRoleCell user={u} isSelf={isSelf} onPendingRole={(usr, newRole) => targets.setPendingRole({ user: usr, newRole })} />
              </div>
            );
          }}
        />
      </div>
    </div>
  );
}
