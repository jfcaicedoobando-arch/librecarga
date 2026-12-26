import { useState } from "react";
import { Link } from "react-router";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { Button } from "@/components/ui/button";
import { Trash2 } from "lucide-react";
import { formatDate } from "@/lib/formatters";
import { UNRESOLVED_EMAIL } from "@/features/admin/services/usuario";
import DoubleConfirmDeleteDialog from "@/components/shared/DoubleConfirmDeleteDialog";
import {
  useUsuariosPortalCliente,
  useUsuariosPortalAgente,
  useDeletePortalUser,
} from "@/features/admin/hooks/usuario";
import type {
  PortalAgenteUserRow,
  PortalClienteUserRow,
} from "@/features/admin/services/usuario/portales";
import { usePortalUsuarioColumns } from "./portalUsuariosColumns";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import SearchInput from "@/components/shared/SearchInput";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";

interface Props {
  tipo: "cliente" | "agente";
}

export function PortalUsuariosTab({ tipo }: Props) {
  const clienteQuery = useUsuariosPortalCliente({ enabled: tipo === "cliente" });
  const agenteQuery = useUsuariosPortalAgente({ enabled: tipo === "agente" });
  const query = tipo === "cliente" ? clienteQuery : agenteQuery;
  const data = query.data ?? [];
  const [busqueda, setBusqueda] = useState("");
  const termino = busqueda.trim().toLocaleLowerCase("es-MX");
  const visibles = data.filter((u) => {
    const entidad = "cliente_nombre" in u ? u.cliente_nombre : u.agente_nombre;
    return [u.email, entidad].some((texto) => texto?.toLocaleLowerCase("es-MX").includes(termino));
  });

  const deleteMutation = useDeletePortalUser(tipo);
  const [deleteTarget, setDeleteTarget] = useState<
    PortalClienteUserRow | PortalAgenteUserRow | null
  >(null);

  const columns = usePortalUsuarioColumns({
    tipo,
    onDelete: setDeleteTarget,
  });

  const fichaPath = tipo === "cliente" ? "/clientes" : "/costeo/agentes";
  const fichaLabel = tipo === "cliente" ? "ficha del cliente" : "ficha del agente";
  const emptyMessage =
    tipo === "cliente"
      ? "Aún no hay clientes con acceso al Portal Cliente."
      : "Aún no hay agentes con acceso al Portal Agente.";
  const emptyHint =
    tipo === "cliente"
      ? "Crea el acceso desde la ficha del cliente para administrarlo aquí."
      : "Crea el acceso desde la ficha del agente para administrarlo aquí.";
  const emptyActionLabel = tipo === "cliente" ? "Ir a clientes" : "Ir a agentes";

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMutation.mutateAsync(deleteTarget.user_id);
      setDeleteTarget(null);
    } catch {
      // notificación gestionada por el hook
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-body-sm text-muted-foreground">
        Las cuentas se crean desde la {" "}
        <Link to={fichaPath} className="underline hover:text-foreground">
          {fichaLabel}
        </Link>
        . Aquí puedes ver el listado y eliminar accesos.
      </p>
      <SearchInput value={busqueda} onChange={setBusqueda} placeholder="Buscar por correo o nombre…" />

      <div className="rounded-md border">
        <ResponsiveDataTable
          columns={columns}
          data={visibles}
          isLoading={query.isLoading}
          isError={query.isError}
          onRetry={() => void query.refetch()}
          emptyState={termino && data.length > 0 ? (
            <EmptyStateInline message="No hay cuentas que coincidan con la búsqueda"
              action={{ label: "Limpiar búsqueda", onClick: () => setBusqueda("") }} />
          ) : (
            <EmptyStateInline
              message={emptyMessage}
              hint={emptyHint}
              action={{ label: emptyActionLabel, to: fichaPath }}
            />
          )}
          emptyMessage={emptyMessage}
          rowKey={(u) => u.id}
          density={TABLE_DENSITY.listado}
          tableClassName="w-full"
          mobileCard={(u) => {
            const entidad = "cliente_nombre" in u ? u.cliente_nombre : u.agente_nombre;
            return (
              <div className="flex items-start justify-between gap-2 text-body-sm">
                <div className="min-w-0 space-y-0.5">
                  <p className={u.email === UNRESOLVED_EMAIL ? "italic text-muted-foreground truncate" : "font-medium truncate"}>{u.email}</p>
                  <p className="text-muted-foreground truncate">{entidad}</p>
                  <p className="text-label text-muted-foreground tabular-nums">{formatDate(u.created_at)}</p>
                </div>
                <Button variant="ghost" size="icon" className="min-h-11 min-w-11 shrink-0 text-muted-foreground hover:text-destructive"
                  onClick={(e) => { e.stopPropagation(); setDeleteTarget(u); }} aria-label={`Eliminar usuario ${u.email}`}>
                  <Trash2 className="size-4" />
                </Button>
              </div>
            );
          }}
        />
      </div>

      <DoubleConfirmDeleteDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open && !deleteMutation.isPending) setDeleteTarget(null);
        }}
        // O3.7.7 (FIX-R3): mismos fallbacks que UsuariosInternosDialogs —
        // antes un email ausente imprimía "El usuario undefined perderá acceso…".
        entityName={deleteTarget?.email ?? "este usuario"}
        description={`El usuario ${deleteTarget?.email ?? "seleccionado"} perderá acceso al portal y será eliminado permanentemente del sistema.`}
        finalDescription="Esta acción no se puede deshacer."
        confirmLabel="Eliminar cuenta"
        onConfirm={handleDelete}
        isPending={deleteMutation.isPending}
      />
    </div>
  );
}
