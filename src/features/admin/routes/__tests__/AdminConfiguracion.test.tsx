import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import AdminConfiguracion from "../AdminConfiguracion";

vi.mock("@/hooks/shared", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("@/features/admin/components/TabSeguridadGlobal", () => ({ default: () => <div>Seguridad mock</div> }));
vi.mock("@/features/admin/components/TabPlanes", () => ({ default: () => <div>Planes mock</div> }));
vi.mock("@/features/admin/components/TabCatalogosGlobales", () => ({ default: () => <div>Catálogos mock</div> }));
vi.mock("@/features/admin/components/ConfigOrganizacion", () => ({ default: () => <div>Org mock</div> }));

describe("AdminConfiguracion", () => {
  it("renderiza tabs con ScrollableTabsList y permite cambiar de sección", () => {
    render(<AdminConfiguracion />);
    expect(screen.getByText("Seguridad mock")).toBeVisible();
    const planesTab = screen.getByRole("tab", { name: /Planes/ });
    fireEvent.mouseDown(planesTab);
    fireEvent.click(planesTab);
    expect(screen.getByText("Planes mock")).toBeVisible();
    const catalogosTab = screen.getByRole("tab", { name: /Catálogos/ });
    fireEvent.mouseDown(catalogosTab);
    fireEvent.click(catalogosTab);
    expect(screen.getByText("Catálogos mock")).toBeVisible();
  });
});
