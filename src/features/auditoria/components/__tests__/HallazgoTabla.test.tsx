import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HallazgoTabla } from "../HallazgoTabla";
import type { HallazgoAuditoria } from "@/features/auditoria/types";

const mobileState = vi.hoisted(() => ({ value: false }));

vi.mock("@/hooks/shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/shared")>()),
  useIsMobile: () => mobileState.value,
}));
vi.mock("../ExplicarHallazgoButton", () => ({
  ExplicarHallazgoButton: () => null,
}));

const conEta: HallazgoAuditoria = {
  embarque_id: "emb-1",
  expediente: "EXP-100",
  cliente_nombre: "ACME",
  modo: "Marítimo",
  estado: "En tránsito",
  eta: "2026-10-15",
  regla: "docs_faltantes",
  severidad: "alto",
  detalle: "Falta BL",
  documentos_faltantes: ["BL"],
};

const sinEta: HallazgoAuditoria = {
  ...conEta,
  embarque_id: "emb-2",
  expediente: "EXP-200",
  eta: null,
};

describe("HallazgoTabla", () => {
  beforeEach(() => {
    mobileState.value = false;
    vi.restoreAllMocks();
  });

  it("muestra ETA, detalle y abre el embarque en nueva pestaña desde escritorio", () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    render(<MemoryRouter><HallazgoTabla hallazgos={[conEta, sinEta]} /></MemoryRouter>);

    expect(screen.getAllByText("Falta BL")).toHaveLength(2);
    expect(screen.getByText("15/10/2026")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Abrir embarque EXP-100 en nueva pestaña" }));
    expect(openSpy).toHaveBeenCalledWith(
      `${window.location.origin}/embarques/emb-1?tab=documentos`,
      "_blank",
      "noopener,noreferrer",
    );
  });

  it("renderiza tarjeta móvil y abre el embarque al hacer clic en el expediente", () => {
    mobileState.value = true;
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    render(<MemoryRouter><HallazgoTabla hallazgos={[conEta]} /></MemoryRouter>);

    fireEvent.click(screen.getByRole("button", { name: "EXP-100" }));
    expect(openSpy).toHaveBeenCalledWith(
      `${window.location.origin}/embarques/emb-1?tab=documentos`,
      "_blank",
      "noopener,noreferrer",
    );
  });
});
