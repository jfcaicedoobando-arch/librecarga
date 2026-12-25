import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router";
import BrokerLayout from "../BrokerLayout";

const { useAuthMock, signOutMock, signOutWithFeedbackMock } = vi.hoisted(() => ({
  useAuthMock: vi.fn(),
  signOutMock: vi.fn(),
  signOutWithFeedbackMock: vi.fn(),
}));

vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: useAuthMock }));
vi.mock("@/lib/auth/signOutWithFeedback", () => ({
  signOutWithFeedback: signOutWithFeedbackMock,
}));
vi.mock("@/components/layout/ThemeToggle", () => ({ ThemeToggle: () => null }));
vi.mock("@/components/feedback/FeedbackButton", () => ({ FeedbackButton: () => null }));
vi.mock("@/components/layout/BrandLockup", () => ({
  BrandLockup: ({ subtitle }: { subtitle?: string }) => <span>{subtitle}</span>,
}));
vi.mock("@/components/layout/portal/PortalUserMenu", () => ({
  PortalUserMenu: ({ initials, clienteName, email, onSignOut }: {
    initials: string;
    clienteName: string | null;
    email: string | null;
    onSignOut: () => void;
  }) => (
    <div>
      <span data-testid="initials">{initials}</span>
      <span>{clienteName ?? email}</span>
      <button type="button" onClick={onSignOut}>Cerrar sesión</button>
    </div>
  ),
}));

function renderBroker(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/broker" element={<BrokerLayout />}>
          <Route index element={<div>Vista empresas</div>} />
          <Route path="consultar" element={<div>Vista consultar</div>} />
          <Route path="comisiones" element={<div>Vista comisiones</div>} />
        </Route>
        <Route path="/login" element={<div>Pantalla login</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("BrokerLayout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    signOutWithFeedbackMock.mockImplementation((fn: () => void, after: () => void) => {
      fn();
      after();
    });
    useAuthMock.mockReturnValue({
      signOut: signOutMock,
      user: { email: "ana.perez@broker.mx", user_metadata: { full_name: "Ana Pérez" } },
    });
  });

  it("muestra iniciales del nombre, navegación y omite la barra de migas en /broker", () => {
    renderBroker("/broker");
    expect(screen.getByTestId("initials")).toHaveTextContent("AP");
    expect(screen.getByText("Vista empresas")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Portal de Brokers" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: /Breadcrumb|Migas/i })).not.toBeInTheDocument();
  });

  it("agrega la miga de la sección activa y deriva iniciales del correo si no hay nombre", () => {
    useAuthMock.mockReturnValue({
      signOut: signOutMock,
      user: { email: "carlos.lopez@broker.mx", user_metadata: {} },
    });
    renderBroker("/broker/comisiones");
    expect(screen.getByTestId("initials")).toHaveTextContent("CL");
    expect(screen.getByText("Vista comisiones")).toBeInTheDocument();
    const crumbs = screen.getByRole("navigation", { name: /Breadcrumb|Migas/i });
    expect(crumbs).toHaveTextContent("Mis empresas");
    expect(crumbs).toHaveTextContent("Comisiones");
  });

  it("usa ? cuando no hay nombre ni correo y redirige a /login al cerrar sesión", () => {
    useAuthMock.mockReturnValue({ signOut: signOutMock, user: null });
    renderBroker("/broker/consultar");
    expect(screen.getByTestId("initials")).toHaveTextContent("?");
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }));
    expect(signOutWithFeedbackMock).toHaveBeenCalledOnce();
    expect(signOutMock).toHaveBeenCalledOnce();
    expect(screen.getByText("Pantalla login")).toBeInTheDocument();
  });
});
