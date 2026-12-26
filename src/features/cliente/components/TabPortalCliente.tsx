import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { ClientUserMobileCard, EstadoUsuarioPortalCliente } from "@/features/cliente/components/ClientUserMobileCard";
import { renderUltimoAcceso } from "@/features/cliente/components/portalUsuarioUtils";
import { UserPlus, Trash2, Globe, Mail } from "lucide-react";
import { formatDate } from "@/lib/formatters";
import {
  useClientUsers,
  useRevokeClientUser,
  useResendClientUserInvite,
} from "@/features/cliente/hooks";
import type { ClientUserEnriched } from "@/features/cliente/services/usuarios";
import PortalInviteDialog from "./PortalInviteDialog";
import { useState } from "react";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { Hint } from "@/components/shared/Hint";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { RevokePortalDialog } from "@/features/cliente/components/RevokePortalDialog";

interface Props {
  clienteId: string;
  organizationId: string;
  canEdit: boolean;
  canInvite?: boolean;
  canRevoke?: boolean;
}

export default function TabPortalCliente({
  clienteId, organizationId, canEdit, canInvite, canRevoke,
}: Props) {
  const [inviteOpen, setInviteOpen] = useState(false);
  const [aRevocar, setARevocar] = useState<ClientUserEnriched | null>(null);
  const puedeInvitar = canInvite ?? canEdit;
  const puedeRevocar = canRevoke ?? canEdit;

  const { data: clientUsers = [], isLoading, isError, isFetching, refetch } = useClientUsers(clienteId);

  const revokeMutation = useRevokeClientUser(clienteId);
  const resendMutation = useResendClientUserInvite(clienteId);

  // Los toasts los emiten `useRevokeClientUser` y `useResendClientUserInvite`.
  const handleResend = (u: ClientUserEnriched) =>
    resendMutation.mutate({ email: u.email, cliente_id: clienteId, organization_id: organizationId });

  const count = clientUsers.length;
  const countBadge = count === 0
    ? <Badge variant="outline">Sin acceso</Badge>
    : <Badge variant="secondary">{count} usuario{count === 1 ? "" : "s"} con acceso</Badge>;

  const cols: ColumnDef<ClientUserEnriched, unknown>[] = defineColumns<ClientUserEnriched>([
    {
      id: "email",
      header: "Email",
      meta: { className: "text-body" },
      cell: ({ row }) => <span className="font-mono font-medium">{row.original.email}</span>,
    },
    {
      id: "estado",
      header: "Estado",
      meta: { width: "w-28" },
      cell: ({ row }) => <EstadoUsuarioPortalCliente usuario={row.original} />,
    },
    {
      id: "ultimo",
      header: "Último acceso",
      meta: { className: "text-body" },
      cell: ({ row }) => {
        const { text, muted } = renderUltimoAcceso(row.original.last_sign_in_at);
        return <span className={muted ? "text-muted-foreground" : ""}>{text}</span>;
      },
    },
    {
      id: "desde",
      header: "Vinculado",
      meta: { className: "text-body" },
      cell: ({ row }) => row.original.created_at ? formatDate(row.original.created_at, "dd MMM yyyy") : "—",
    },
    {
      id: "acc",
      header: "",
      meta: { width: "w-32" },
      cell: ({ row }) => {
        const u = row.original;
        const pendiente = !u.email_confirmed_at || !u.last_sign_in_at;
        const mostrarReenviar = puedeInvitar && pendiente;
        if (!mostrarReenviar && !puedeRevocar) return null;
        return (
          <div className="flex items-center gap-1">
            {mostrarReenviar && (
              <Hint label="Reenviar invitación">
                <span className="inline-flex" tabIndex={resendMutation.isPending ? 0 : undefined}>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label="Reenviar invitación"
                    onClick={(e) => { e.stopPropagation(); handleResend(u); }}
                    disabled={resendMutation.isPending}
                  >
                    <Mail className="size-4" />
                  </Button>
                </span>
              </Hint>
            )}
            {puedeRevocar && (
              <Hint label="Revocar acceso">
                <span className="inline-flex" tabIndex={revokeMutation.isPending ? 0 : undefined}>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label="Revocar acceso"
                    onClick={(e) => { e.stopPropagation(); setARevocar(u); }}
                    disabled={revokeMutation.isPending}
                  >
                    <Trash2 className="size-4 text-destructive" />
                  </Button>
                </span>
              </Hint>
            )}
          </div>
        );
      },
    },
  ]);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="flex flex-wrap items-center gap-2">
            <Globe className="size-4 shrink-0" aria-hidden="true" />
            <span>Acceso al Portal de Cliente</span>
            {!isLoading && !isError && countBadge}
          </CardTitle>
          {puedeInvitar && (
            <Button size="sm" className="min-h-11 sm:min-h-9 self-start sm:self-auto" onClick={() => setInviteOpen(true)}>
              <UserPlus className="size-4 mr-1" aria-hidden="true" /> Invitar
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {isLoading && <EmptyStateInline loading message="Cargando accesos…" className="py-4" />}
          {isError && (
            <ErrorStateInline
              className="mb-3"
              title="No pudimos consultar los accesos al portal"
              message={count ? "Mostramos los últimos accesos consultados." : "Reintenta para consultar los usuarios de este cliente."}
              onRetry={() => void refetch()}
              retrying={isFetching}
            />
          )}
          {!isLoading && (!isError || count > 0) && (
            <ResponsiveDataTable
              columns={cols}
              data={clientUsers}
              rowKey={(cu) => cu.id}
              emptyMessage="No hay usuarios con acceso al portal para este cliente."
              density={TABLE_DENSITY.embebida}
              mobileCard={(cu) => (
                <ClientUserMobileCard
                  usuario={cu}
                  canEdit={canEdit}
                  canResend={puedeInvitar}
                  canRevoke={puedeRevocar}
                  onResend={handleResend}
                  onRevoke={() => setARevocar(cu)}
                  resendPending={resendMutation.isPending}
                  revokePending={revokeMutation.isPending}
                />
              )}
            />
          )}
        </CardContent>
      </Card>

      {puedeInvitar && (
        <PortalInviteDialog open={inviteOpen} onOpenChange={setInviteOpen} clienteId={clienteId} organizationId={organizationId} />
      )}
      <RevokePortalDialog
        usuario={aRevocar}
        isPending={revokeMutation.isPending}
        onClose={() => setARevocar(null)}
        onConfirm={(id) => revokeMutation.mutate(id, { onSuccess: () => setARevocar(null) })}
      />
    </div>
  );
}
