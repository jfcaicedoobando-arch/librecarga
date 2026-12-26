/**
 * Diálogo de asignación de responsable a un hallazgo de auditoría.
 * Pura presentación: la lógica vive en `useAsignarResponsableController`.
 */
import { Hand, UserPlus } from "lucide-react";
import { useId, useState } from "react";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { formatDateOnlyLocal } from "@/lib/date/dateOnly";
import {
  SIN_RESPONSABLE,
  useAsignarResponsableController,
} from "@/features/auditoria/hooks";
import type { AuditoriaRevision, HallazgoAuditoria } from "@/features/auditoria/types";
import { AsignacionExistenteInfo } from "@/features/auditoria/components/asignarResponsable/AsignacionExistenteInfo";
import { FechaLimitePicker } from "@/features/auditoria/components/asignarResponsable/FechaLimitePicker";

interface Props {
  hallazgo: HallazgoAuditoria | null;
  revisionExistente: AuditoriaRevision | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function computeAsignarIsDirty(
  responsableId: string,
  fechaLimite: Date | undefined,
  revision?: AuditoriaRevision | null,
): boolean {
  const actualIso = fechaLimite ? formatDateOnlyLocal(fechaLimite) : "";
  const originalIso = revision?.fecha_limite ? revision.fecha_limite.slice(0, 10) : "";
  return (
    responsableId !== (revision?.responsable_id ?? SIN_RESPONSABLE) ||
    actualIso !== originalIso
  );
}

function HallazgoDescripcion({ hallazgo }: { hallazgo: HallazgoAuditoria }) {
  return (
    <span className="block space-y-1">
      <span className="block">
        <span className="font-medium text-foreground">Expediente:</span>{" "}
        <span className="font-mono tabular-nums">{hallazgo.expediente}</span>
      </span>
      <span className="block">
        <span className="font-medium text-foreground">Cliente:</span>{" "}
        {hallazgo.cliente_nombre || "—"}
      </span>
      <span className="block text-foreground/80 pt-1">{hallazgo.detalle}</span>
    </span>
  );
}

function submitLabel(cargando: boolean, yaAsignado: boolean): string {
  if (cargando) return "Guardando…";
  return yaAsignado ? "Actualizar" : "Asignar";
}

export function AsignarResponsableDialog({
  hallazgo,
  revisionExistente,
  open,
  onOpenChange,
}: Props) {
  const responsableId = useId();
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (!open) setFechaInvalida(false);
  }
  const ctrl = useAsignarResponsableController({
    hallazgo,
    revisionExistente,
    open,
    onClose: () => onOpenChange(false),
  });

  if (!hallazgo) return null;

  const guardarBloqueado = ctrl.cargando || ctrl.loadingUsers || ctrl.errorUsers || fechaInvalida;

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      isDirty={computeAsignarIsDirty(ctrl.responsableId, ctrl.fechaLimite, revisionExistente)}
      busy={ctrl.cargando}
      icon={UserPlus}
      title={ctrl.yaAsignado ? "Reasignar responsable" : "Asignar responsable"}
      description={<HallazgoDescripcion hallazgo={hallazgo} />}
      size="lg"
      footer={
        <>
          {!ctrl.yoSoyResponsable && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => ctrl.submit(true)}
              disabled={ctrl.cargando || fechaInvalida}
              className="mr-auto gap-1.5"
            >
              <Hand className="h-3.5 w-3.5" />
              Tomarlo yo
            </Button>
          )}
          <FormDialogCancelarBoton
            onCancelar={() => onOpenChange(false)}
            disabled={ctrl.cargando}
          />
          <Button size="sm" onClick={() => ctrl.submit(false)} disabled={guardarBloqueado} loading={ctrl.cargando}>
            {submitLabel(ctrl.cargando, ctrl.yaAsignado)}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor={responsableId}>Responsable</Label>
          <Select
            value={ctrl.responsableId}
            onValueChange={ctrl.setResponsableId}
            disabled={ctrl.loadingUsers || ctrl.errorUsers}
          >
            <SelectTrigger id={responsableId} className="min-h-11 md:h-9 md:min-h-0 text-body">
              <SelectValue
                placeholder={ctrl.loadingUsers ? "Cargando…" : "Selecciona un responsable"}
              />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={SIN_RESPONSABLE}>— Sin responsable —</SelectItem>
              {ctrl.asignables.map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.email}{" "}
                  <span className="text-muted-foreground text-label ml-1">({u.role})</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {ctrl.errorUsers && <ErrorStateInline title="No se pudo consultar la lista de responsables"
            message="Reintenta para recuperar las opciones de asignación." onRetry={() => void ctrl.refetchUsers()} retrying={ctrl.fetchingUsers} />}
        </div>

        <FechaLimitePicker
          fechaLimite={ctrl.fechaLimite}
          onChange={ctrl.setFechaLimite}
          disabled={ctrl.cargando}
          onInvalidChange={setFechaInvalida}
        />

        {ctrl.yaAsignado && revisionExistente && (
          <AsignacionExistenteInfo revisionExistente={revisionExistente} />
        )}
      </div>
    </FormDialogShell>
  );
}
