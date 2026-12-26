import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router";
import AgenteLayout from "../AgenteLayout";

const { ctxMock } = vi.hoisted(() => ({ ctxMock: vi.fn() }));

vi.mock("@/lib/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { email: "agente@demo.mx" }, signOut: vi.fn() }),
}));
vi.mock("@/lib/contexts/BreadcrumbContext", () => ({
  useBreadcrumbLabels: () => ({}),
}));
vi.mock("@/features/portal-agente/hooks", () => ({
  useAgenteContext: () => ({ data: ctxMock() }),
}));
vi.mock("@/components/layout/ThemeToggle", () => ({ ThemeToggle: () => null }));
vi.mock("@/components/feedback/FeedbackButton", () => ({ FeedbackButton: () => null }));
vi.mock("@/components/layout/BrandLockup", () => ({
  BrandLockup: ({ subtitle }: { subtitle?: string }) => <span>{subtitle}</span>,
}));
vi.mock("@/components/layout/portal/PortalUserMenu", () => ({
  PortalUserMenu: () => null,
}));
vi.mock("@/components/layout/portal/PortalBreadcrumbsBar", () => ({
  PortalBreadcrumbsBar: () => null,
}));
vi.mock("@/components/shared/Hint", () => ({
  Hint: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

function renderAgente(element: React.ReactNode = <div>Vista agente</div>) {
  return render(
    <MemoryRouter initialEntries={["/agente"]}>
      <Routes>
        <Route path="/agente" element={<AgenteLayout />}>
          <Route index element={element} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe("AgenteLayout — paridad entre portales", () => {
  it("expone el skip-link homologado, estado activo y nombre de organización en footer", () => {
    ctxMock.mockReturnValue({ agenteNombre: "Naviera Sol", organizacionNombre: "Agencia MX" });
    renderAgente();
    const skip = screen.getByRole("link", { name: "Saltar al contenido principal" });
    expect(skip.className).toContain("focus:bg-card");
    expect(screen.getByRole("main")).toHaveAttribute("tabindex", "-1");
    expect(screen.getByText(/Agencia MX · Portal del Agente/)).toBeInTheDocument();
  });

  it("usa Libre Carga como fallback y aísla errores de la ruta hija con ErrorBoundary", () => {
    ctxMock.mockReturnValue(undefined);
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const Crash = () => { throw new Error("boom-agente"); };
    renderAgente(<Crash />);
    expect(screen.getByText(/Libre Carga · Portal del Agente/)).toBeInTheDocument();
    expect(screen.getByText(/algo salió mal/i)).toBeInTheDocument();
    errSpy.mockRestore();
  });
});
