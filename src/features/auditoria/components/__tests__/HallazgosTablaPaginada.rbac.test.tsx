import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HallazgosTablaPaginada } from "../HallazgosTablaPaginada";
import type { HallazgoAuditoria } from "@/features/auditoria/types";

const authState = {
  user: { id: "u-1" },
  effectiveRole: "viewer" as string,
};

vi.mock("@/lib/contexts/AuthContext", () => ({
  useAuth: () => authState,
}));

vi.mock("@/features/auditoria/hooks/useAuditoriaRevisiones", async () => {
  const actual = await vi.importActual<typeof import("@/features/auditoria/hooks/useAuditoriaRevisiones")>(
    "@/features/auditoria/hooks/useAuditoriaRevisiones",
  );
  return { ...actual, useAuditoriaRevisiones: () => ({ data: new Map() }) };
});

vi.mock("@/features/auditoria/components/MarcarRevisadoDialog", () => ({
  MarcarRevisadoDialog: () => <div data-testid="marcar-dialog" />,
}));
vi.mock("@/features/auditoria/components/AsignarResponsableDialog", () => ({
  AsignarResponsableDialog: () => <div data-testid="asignar-dialog" />,
}));
vi.mock("@/features/auditoria/components/MarcarRevisadosBulkDialog", () => ({
  MarcarRevisadosBulkDialog: () => <div data-testid="bulk-dialog" />,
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

describe("HallazgosTablaPaginada RBAC", () => {
  it("oculta checkboxes, acciones en lote, botones y diálogos para roles sin escritura", () => {
    authState.effectiveRole = "viewer";
    render(<HallazgosTablaPaginada hallazgos={[hallazgo]} />);
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Marcar revisado" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Asignar" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("marcar-dialog")).not.toBeInTheDocument();
    expect(screen.queryByTestId("asignar-dialog")).not.toBeInTheDocument();
    expect(screen.queryByTestId("bulk-dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Pendiente")).toBeInTheDocument();
    expect(screen.getByText("Sin asignar")).toBeInTheDocument();
  });

  it("muestra checkboxes, botones y diálogos para roles permitidos", () => {
    authState.effectiveRole = "coordinador_logistico";
    render(<HallazgosTablaPaginada hallazgos={[hallazgo]} />);
    expect(screen.getAllByRole("checkbox").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Marcar revisado" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Asignar" })).toBeInTheDocument();
    expect(screen.getByTestId("marcar-dialog")).toBeInTheDocument();
    expect(screen.getByTestId("asignar-dialog")).toBeInTheDocument();
    expect(screen.getByTestId("bulk-dialog")).toBeInTheDocument();
  });
});
