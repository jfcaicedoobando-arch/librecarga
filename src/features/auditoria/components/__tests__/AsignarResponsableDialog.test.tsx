import type { ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AsignarResponsableDialog } from "../AsignarResponsableDialog";
import type { AuditoriaRevision, HallazgoAuditoria } from "@/features/auditoria/types";

const ctrlState = vi.hoisted(() => ({
  responsableId: "__sin_responsable__",
  fechaLimite: undefined as Date | undefined,
  cargando: false,
  yaAsignado: false,
  yoSoyResponsable: false,
  loadingUsers: false,
  errorUsers: false,
  fetchingUsers: false,
  asignables: [{ id: "u-1", email: "op@test.com", role: "operador" }],
  setResponsableId: vi.fn(),
  setFechaLimite: vi.fn(),
  submit: vi.fn(),
  refetchUsers: vi.fn(),
}));

const capturedIsDirty = vi.hoisted(() => ({ value: false }));

vi.mock("@/features/auditoria/hooks", () => ({
  SIN_RESPONSABLE: "__sin_responsable__",
  useAsignarResponsableController: () => ctrlState,
}));

vi.mock("@/components/shared/FormDialogShell", () => ({
  FormDialogShell: ({
    open,
    isDirty,
    title,
    description,
    footer,
    children,
  }: {
    open: boolean;
    isDirty?: boolean;
    title: ReactNode;
    description?: ReactNode;
    footer: ReactNode;
    children: ReactNode;
  }) => {
    capturedIsDirty.value = Boolean(isDirty);
    return open ? (
      <div role="dialog">
        <h2>{title}</h2>
        <div>{description}</div>
        {children}
        <div>{footer}</div>
      </div>
    ) : null;
  },
}));

const hallazgo: HallazgoAuditoria = {
  embarque_id: "emb-1",
  expediente: "EXP-100",
  cliente_nombre: "ACME",
  modo: "Marítimo",
  estado: "En tránsito",
  eta: null,
  regla: "docs_faltantes",
  severidad: "alto",
  detalle: "Falta BL",
  documentos_faltantes: [],
};

const revisionBase: AuditoriaRevision = {
  id: "rev-1",
  embarque_id: "emb-1",
  regla: "docs_faltantes",
  detalle_hash: "h-1",
  detalle: "Falta BL",
  estado_revision: "pendiente",
  accion_tomada: null,
  revisado_por: null,
  revisado_por_email: null,
  responsable_id: "__sin_responsable__",
  responsable_email: null,
  asignado_por: null,
  asignado_por_email: null,
  asignado_at: null,
  fecha_limite: "2026-10-15T00:00:00Z",
  snoozed_until: null,
  snooze_motivo: null,
  created_at: "2026-10-01T00:00:00Z",
  updated_at: "2026-10-01T00:00:00Z",
};

describe("AsignarResponsableDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ctrlState.responsableId = "__sin_responsable__";
    ctrlState.fechaLimite = undefined;
  });

  it("detecta cambios de fecha límite en isDirty y permite cancelar", () => {
    ctrlState.fechaLimite = new Date(2026, 9, 20);
    const onOpenChange = vi.fn();
    render(
      <AsignarResponsableDialog
        hallazgo={hallazgo}
        revisionExistente={revisionBase}
        open
        onOpenChange={onOpenChange}
      />,
    );
    expect(capturedIsDirty.value).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("no marca isDirty cuando la fecha límite coincide con la revisión existente", () => {
    ctrlState.fechaLimite = new Date(2026, 9, 15);
    render(
      <AsignarResponsableDialog
        hallazgo={hallazgo}
        revisionExistente={revisionBase}
        open
        onOpenChange={vi.fn()}
      />,
    );
    expect(capturedIsDirty.value).toBe(false);
  });

  it("muestra descripción, envía la asignación y limpia estado al cerrar", () => {
    const { rerender } = render(
      <AsignarResponsableDialog
        hallazgo={hallazgo}
        revisionExistente={null}
        open
        onOpenChange={vi.fn()}
      />,
    );
    expect(screen.getByText("EXP-100")).toBeInTheDocument();
    expect(screen.getByText(/ACME/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Asignar" }));
    expect(ctrlState.submit).toHaveBeenCalledWith(false);
    rerender(
      <AsignarResponsableDialog
        hallazgo={hallazgo}
        revisionExistente={null}
        open={false}
        onOpenChange={vi.fn()}
      />,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
