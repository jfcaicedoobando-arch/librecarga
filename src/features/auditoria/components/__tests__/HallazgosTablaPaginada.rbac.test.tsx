import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { HallazgosTablaPaginada } from "../HallazgosTablaPaginada";
import type { AuditoriaRevision, HallazgoAuditoria } from "@/features/auditoria/types";
import { revisionKey } from "@/features/auditoria/hooks/useAuditoriaRevisiones";

const authState = {
  user: { id: "u-1" },
  effectiveRole: "viewer" as string,
};
const revisionesState = {
  data: new Map<string, AuditoriaRevision>(),
};

vi.mock("@/lib/contexts/AuthContext", () => ({
  useAuth: () => authState,
}));

vi.mock("@/features/auditoria/hooks/useAuditoriaRevisiones", async () => {
  const actual = await vi.importActual<typeof import("@/features/auditoria/hooks/useAuditoriaRevisiones")>(
    "@/features/auditoria/hooks/useAuditoriaRevisiones",
  );
  return { ...actual, useAuditoriaRevisiones: () => ({ data: revisionesState.data }) };
});

vi.mock("@/features/auditoria/components/MarcarRevisadoDialog", () => ({
  MarcarRevisadoDialog: ({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) => (
    <div data-testid="marcar-dialog" data-open={String(open)}>
      {open && <button onClick={() => onOpenChange(false)}>cerrar-marcar</button>}
    </div>
  ),
}));
vi.mock("@/features/auditoria/components/AsignarResponsableDialog", () => ({
  AsignarResponsableDialog: ({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) => (
    <div data-testid="asignar-dialog" data-open={String(open)}>
      {open && <button onClick={() => onOpenChange(false)}>cerrar-asignar</button>}
    </div>
  ),
}));
vi.mock("@/features/auditoria/components/MarcarRevisadosBulkDialog", () => ({
  MarcarRevisadosBulkDialog: ({ open }: { open: boolean }) => (
    <div data-testid="bulk-dialog" data-open={String(open)} />
  ),
}));
vi.mock("@/features/auditoria/components/ExplicarHallazgoButton", () => ({
  ExplicarHallazgoButton: () => null,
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

const hallazgoRevisado: HallazgoAuditoria = { ...hallazgo, embarque_id: "emb-2", expediente: "EXP-200" };
const hallazgoEnProgreso: HallazgoAuditoria = { ...hallazgo, embarque_id: "emb-3", expediente: "EXP-300" };

function rev(overrides: Partial<AuditoriaRevision>): AuditoriaRevision {
  return {
    id: "r-1",
    embarque_id: "emb-1",
    regla: "docs_faltantes",
    detalle_hash: "h-1",
    detalle: "Falta BL",
    estado_revision: "pendiente",
    accion_tomada: null,
    revisado_por: null,
    revisado_por_email: null,
    responsable_id: null,
    responsable_email: null,
    asignado_por: null,
    asignado_por_email: null,
    asignado_at: null,
    fecha_limite: null,
    snoozed_until: null,
    snooze_motivo: null,
    created_at: "2026-10-01T00:00:00Z",
    updated_at: "2026-10-01T00:00:00Z",
    ...overrides,
  };
}

describe("HallazgosTablaPaginada RBAC", () => {
  it("oculta checkboxes, acciones en lote, botones y diálogos para roles sin escritura", () => {
    authState.effectiveRole = "viewer";
    revisionesState.data = new Map([
      [revisionKey(hallazgoRevisado), rev({ id: "r-2", embarque_id: "emb-2", estado_revision: "revisado" })],
      [revisionKey(hallazgoEnProgreso), rev({
        id: "r-3",
        embarque_id: "emb-3",
        estado_revision: "en_progreso",
        responsable_id: "u-2",
        responsable_email: "ana@test.com",
      })],
    ]);
    render(<MemoryRouter><HallazgosTablaPaginada hallazgos={[hallazgo, hallazgoRevisado, hallazgoEnProgreso]} mostrarRevisadosDefault /></MemoryRouter>);
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Marcar revisado" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Asignar" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("marcar-dialog")).not.toBeInTheDocument();
    expect(screen.queryByTestId("asignar-dialog")).not.toBeInTheDocument();
    expect(screen.queryByTestId("bulk-dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Pendiente")).toBeInTheDocument();
    expect(screen.getByText("Revisado")).toBeInTheDocument();
    expect(screen.getByText("En progreso")).toBeInTheDocument();
    expect(screen.getByText("ana@test.com")).toBeInTheDocument();
    expect(screen.getByText("Sin asignar")).toBeInTheDocument();
  });

  it("muestra checkboxes, botones y diálogos para roles permitidos y permite abrir/cerrar acciones", () => {
    authState.effectiveRole = "coordinador_logistico";
    revisionesState.data = new Map();
    render(<MemoryRouter><HallazgosTablaPaginada hallazgos={[hallazgo]} /></MemoryRouter>);
    const checkboxes = screen.getAllByRole("checkbox");
    expect(checkboxes.length).toBeGreaterThan(0);
    fireEvent.click(checkboxes[1]);
    fireEvent.click(screen.getByRole("button", { name: "Marcar como revisados" }));
    expect(screen.getByTestId("bulk-dialog")).toHaveAttribute("data-open", "true");

    fireEvent.click(screen.getByRole("button", { name: "Marcar revisado" }));
    expect(screen.getByTestId("marcar-dialog")).toHaveAttribute("data-open", "true");
    fireEvent.click(screen.getByRole("button", { name: "cerrar-marcar" }));
    expect(screen.getByTestId("marcar-dialog")).toHaveAttribute("data-open", "false");

    fireEvent.click(screen.getByRole("button", { name: "Asignar" }));
    expect(screen.getByTestId("asignar-dialog")).toHaveAttribute("data-open", "true");
    fireEvent.click(screen.getByRole("button", { name: "cerrar-asignar" }));
    expect(screen.getByTestId("asignar-dialog")).toHaveAttribute("data-open", "false");
  });

  it("permite quitar el filtro de ETA vencida desde la insignia", () => {
    authState.effectiveRole = "viewer";
    revisionesState.data = new Map();
    render(
      <MemoryRouter>
        <HallazgosTablaPaginada
          hallazgos={[{ ...hallazgo, eta: "2020-01-01" }]}
          initialFilters={{ soloVencidos: true }}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText("ETA vencida")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Quitar filtro de ETA vencida" }));
    expect(screen.queryByText("ETA vencida")).not.toBeInTheDocument();
  });

  it("HallazgosTablaPaginada permite abrir revisión para estados revisado y en_progreso con permisos", () => {
    authState.effectiveRole = "coordinador_logistico";
    revisionesState.data = new Map([
      [revisionKey(hallazgoRevisado), rev({ id: "r-2", embarque_id: "emb-2", estado_revision: "revisado" })],
      [revisionKey(hallazgoEnProgreso), rev({ id: "r-3", embarque_id: "emb-3", estado_revision: "en_progreso" })],
    ]);
    render(
      <MemoryRouter>
        <HallazgosTablaPaginada
          hallazgos={[hallazgoRevisado, hallazgoEnProgreso]}
          mostrarRevisadosDefault
        />
      </MemoryRouter>,
    );
    const btnRevisado = screen.getByRole("button", { name: "Revisado" });
    const btnEnProgreso = screen.getByRole("button", { name: "En progreso" });
    expect(btnRevisado).toHaveClass("min-h-11", "md:h-7", "md:min-h-0");
    expect(btnEnProgreso).toHaveClass("min-h-11", "md:h-7", "md:min-h-0");
    const btnAbrir = screen.getByRole("button", { name: "Abrir embarque EXP-200" });
    expect(btnAbrir).toHaveClass("min-h-11", "min-w-11", "md:h-7", "md:w-7");
  });
});
