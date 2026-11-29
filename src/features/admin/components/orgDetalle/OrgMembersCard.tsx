import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { DataTable, defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { Trash2, UserPlus, Users } from "lucide-react";
import type { MemberRow } from "@/features/admin/hooks";
import type { AppRole } from "@/types/appRole";
import {
  ASSIGNABLE_ROLE_GROUPS,
  LEGACY_ROLES,
  ROLE_BADGE_CLASSES,
  ROLE_LABELS,
} from "@/features/admin/domain/roles/roleCatalog";
import { COL_W } from "@/components/shared/dataTable/columnWidths";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { OrgMemberRoleChangeDialog, type PendingMemberRole } from "./members/OrgMemberRoleChangeDialog";

interface OrgMembersCardProps {
  members: MemberRow[];
  loading: boolean;
  onAddClick: () => void;
  onChangeRole: (memberId: string, role: AppRole) => void | Promise<unknown>;
  onRemove: (memberId: string) => void | Promise<unknown>;
}

/**
 * v13.232.0 · Confirmación de eliminación migrada a `ConfirmActionDialog`
 * a nivel Card (un único diálogo compartido). Se guarda la fila objetivo
 * en estado local, en lugar de un AlertDialog por fila (Lote 7d.2).
 */
export function OrgMembersCard({ members, loading, onAddClick, onChangeRole, onRemove }: OrgMembersCardProps) {
  const [memberAEliminar, setMemberAEliminar] = useState<MemberRow | null>(null);
  const [removing, setRemoving] = useState(false);
  const [pendingRole, setPendingRole] = useState<PendingMemberRole | null>(null);
  const [changingRole, setChangingRole] = useState(false);

  const handleConfirmRemove = async () => {
    if (!memberAEliminar) return;
    setRemoving(true);
    try {
      await onRemove(memberAEliminar.id);
      setMemberAEliminar(null);
    } catch {
      // El caller (hook) notifica el error; mantener diálogo abierto si falla.
    } finally {
      setRemoving(false);
    }
  };

  const handleConfirmRoleChange = async () => {
    if (!pendingRole) return;
    setChangingRole(true);
    try {
      await onChangeRole(pendingRole.member.id, pendingRole.newRole);
      setPendingRole(null);
    } catch {
      // El caller (hook) notifica el error; mantener diálogo abierto si falla.
    } finally {
      setChangingRole(false);
    }
  };

  const columns: ColumnDef<MemberRow, unknown>[] = defineColumns<MemberRow>([
    { id: "email", header: "Usuario", meta: { width: COL_W.texto, className: "font-medium" }, cell: ({ row }) => row.original.email ?? row.original.user_id },
    {
      id: "role",
      header: "Rol",
      meta: { width: COL_W.ruta },
      cell: ({ row }) => {
        const r = row.original.role as AppRole;
        return <Badge className={ROLE_BADGE_CLASSES[r] ?? ""}>{ROLE_LABELS[r] ?? r}</Badge>;
      },
    },
    {
      id: "change_role", header: "Cambiar rol", meta: { width: COL_W.texto },
      cell: ({ row }) => {
        const m = row.original;
        const currentRole = m.role as AppRole;
        const isLegacy = (LEGACY_ROLES as readonly string[]).includes(currentRole);
        return (
          <Select
            value={currentRole}
            onValueChange={(val) => {
              const next = val as AppRole;
              if (next !== currentRole) setPendingRole({ member: m, newRole: next });
            }}
          >
            <SelectTrigger className="w-[200px]" aria-label={`Cambiar rol de ${m.email ?? m.user_id}`}><SelectValue /></SelectTrigger>
            <SelectContent>
              {ASSIGNABLE_ROLE_GROUPS.map((group) => (
                <SelectGroup key={group.label}>
                  <SelectLabel>{group.label}</SelectLabel>
                  {group.roles.map((r) => (
                    <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>
                  ))}
                </SelectGroup>
              ))}
              {isLegacy && (
                <SelectGroup>
                  <SelectLabel>Legacy</SelectLabel>
                  <SelectItem value={currentRole} disabled>{ROLE_LABELS[currentRole]}</SelectItem>
                </SelectGroup>
              )}
            </SelectContent>
          </Select>
        );
      },
    },
    {
      id: "eliminar", header: "", meta: { headerClassName: "w-12" },
      cell: ({ row }) => (
        <Button
          variant="ghost"
          size="icon"
          className="min-h-11 min-w-11 md:h-8 md:w-8 md:min-h-0 md:min-w-0 text-destructive hover:text-destructive"
          aria-label={`Eliminar miembro ${row.original.email ?? row.original.user_id}`}
          onClick={() => setMemberAEliminar(row.original)}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      ),
    },
  ]);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="flex items-center gap-2">
          <Users className="h-5 w-5" /> Miembros ({members.length})
        </CardTitle>
        <Button size="sm" className="gap-1" onClick={onAddClick}>
          <UserPlus className="h-4 w-4" /> Crear miembro
        </Button>
      </CardHeader>
      <CardContent>
        <DataTable
          columns={columns}
          data={members}
          isLoading={loading}
          emptyMessage="Sin miembros."
          rowKey={(m) => m.id}
          density={TABLE_DENSITY.listado}
          tableClassName="w-full"
        />
      </CardContent>

      <ConfirmActionDialog
        open={!!memberAEliminar}
        onOpenChange={(o) => { if (!o && !removing) setMemberAEliminar(null); }}
        title="¿Eliminar miembro?"
        variant="destructive"
        confirmLabel="Eliminar"
        isPending={removing}
        onConfirm={handleConfirmRemove}
        description={
          memberAEliminar
            ? <>Se eliminará a <strong>{memberAEliminar.email}</strong> de esta organización. El usuario seguirá existiendo en el sistema.</>
            : null
        }
      />

      <OrgMemberRoleChangeDialog
        pendingRole={pendingRole}
        isPending={changingRole}
        onConfirm={handleConfirmRoleChange}
        onCancel={() => setPendingRole(null)}
      />
    </Card>
  );
}
