/**
 * VendedorSelect — selector de usuario para asignar como vendedor/owner.
 *
 * Sólo se muestra a los roles que pueden gestionar CUALQUIER registro CRM
 * (`canReasignarVendedorCrm`). Un vendedor conserva su asignación actual, pero
 * no ve un selector que la RLS le rechazaría al guardar.
 */
import { useId } from "react";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { useUsuarios } from "@/features/admin/hooks/usuario";
import { usePermissions } from "@/hooks/shared";
import { CRM_ESCRITURA_REGISTROS, hasRole } from "@/lib/access/permissionMatrix";
import type { AppRole } from "@/types/appRole";

interface Props {
  value: string | null;
  email?: string;
  onChange: (userId: string | null, email: string) => void;
  label?: string;
  disabled?: boolean;
}

export default function VendedorSelect({ value, onChange, label = "Vendedor asignado", disabled = false }: Props) {
  const selectId = useId();
  const { canReasignarVendedorCrm } = usePermissions();
  const { data: users = [] } = useUsuarios({ enabled: canReasignarVendedorCrm });

  if (!canReasignarVendedorCrm) return null;

  // Candidatos = roles que pueden crear/ser dueños operativos de registros CRM
  // (espejo de CRM_ESCRITURA_REGISTROS; sin lista literal divergente).
  const candidatos = users.filter((u) => hasRole(CRM_ESCRITURA_REGISTROS, u.role as AppRole));

  return (
    <div className="space-y-1">
      <Label htmlFor={selectId}>{label}</Label>
      <Select
        value={value ?? "ninguno"}
        onValueChange={(v) => {
          if (v === "ninguno") return onChange(null, "");
          const u = candidatos.find((x) => x.user_id === v);
          onChange(v, u?.email ?? "");
        }}
        disabled={disabled}
      >
        <SelectTrigger id={selectId}><SelectValue placeholder="Sin asignar…" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="ninguno">Sin asignar</SelectItem>
          {candidatos.map((u) => (
            <SelectItem key={u.user_id} value={u.user_id}>{u.email}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
