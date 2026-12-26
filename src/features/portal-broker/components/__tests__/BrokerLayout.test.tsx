import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router";
import BrokerLayout from "../BrokerLayout";

const { useAuthMock, signOutMock, signOutWithFeedbackMock, useBrokerOrgsMock } = vi.hoisted(() => ({
  useAuthMock: vi.fn(),
  signOutMock: vi.fn(),
  signOutWithFeedbackMock: vi.fn(),
  useBrokerOrgsMock: vi.fn(),
}));

vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: useAuthMock }));
vi.mock("../../hooks/useBrokerPortal", () => ({ useBrokerOrganizaciones: useBrokerOrgsMock }));
vi.mock("@/lib/auth/signOutWithFeedback", () => ({
  signOutWithFeedback: signOutWithFeedbackMock,
}));
vi.mock("@/components/layout/ThemeToggle", () => ({ ThemeToggle: () => null }));
vi.mock("@/components/feedback/FeedbackButton", () => ({ FeedbackButton: () => null }));
vi.mock("@/components/layout/BrandLockup", () => ({
  BrandLockup: ({ subtitle }: { subtitle?: string }) => <span>{subtitle}</span>,
}));
vi.mock("@/components/layout/portal/PortalUserMenu", () => ({
  PortalUserMenu: ({ initials, clienteName, email, onSignOut, onChangePassword }: {
    initials: string;
    clienteName: string | null;
    email: string | null;
    onSignOut: () => void;
    onChangePassword?: () => void;
  }) => (
    <div>
      <span data-testid="initials">{initials}</span>
      <span>{clienteName ?? email}</span>
      {onChangePassword && (
        <button type="button" onClick={onChangePassword}>Cambiar contraseña</button>
      )}
      <button type="button" onClick={onSignOut}>Cerrar sesión</button>
    </div>
  ),
}));
vi.mock("@/components/shared/dialogs/CambiarPasswordDialog", () => ({
  CambiarPasswordDialog: ({ open, onOpenChange, method }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    method?: string;
  }) => (open ? (
    <div role="dialog" data-method={method}>
      <button type="button" onClick={() => onOpenChange(false)}>Cerrar diálogo password</button>
    </div>
  ) : null),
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
    useBrokerOrgsMock.mockReturnValue({ data: [{ broker_id: "b1", organizacion: "Agencia Demo" }] });
  });

  it("muestra iniciales del nombre, navegación y omite la barra de migas en /broker", () => {
    renderBroker("/broker");
    expect(screen.getByTestId("initials")).toHaveTextContent("AP");
    expect(screen.getByText("Vista empresas")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Portal de Brokers" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: /Breadcrumb|Migas/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Saltar al contenido principal" })).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("link", { name: "Mis empresas" }).className).toContain("bg-accent/10");
    expect(screen.getByText(/Agencia Demo · Portal de Brokers/)).toBeInTheDocument();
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
    useBrokerOrgsMock.mockReturnValue({ data: [] });
    renderBroker("/broker/consultar");
    expect(screen.getByTestId("initials")).toHaveTextContent("?");
    expect(screen.getByText(/Libre Carga · Portal de Brokers/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }));
    expect(signOutWithFeedbackMock).toHaveBeenCalledOnce();
    expect(signOutMock).toHaveBeenCalledOnce();
    expect(screen.getByText("Pantalla login")).toBeInTheDocument();
  });

  it("aísla fallos de la ruta hija con ErrorBoundary", () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const Crash = () => { throw new Error("boom-broker"); };
    render(
      <MemoryRouter initialEntries={["/broker"]}>
        <Routes>
          <Route path="/broker" element={<BrokerLayout />}>
            <Route index element={<Crash />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText(/algo salió mal/i)).toBeInTheDocument();
    errSpy.mockRestore();
  });

  it("BrokerLayout abre CambiarPasswordDialog con BROKER_CAMBIAR_PASSWORD", () => {
    renderBroker("/broker");
    fireEvent.click(screen.getByRole("button", { name: "Cambiar contraseña" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("data-method", "BROKER_CAMBIAR_PASSWORD");
    fireEvent.click(screen.getByRole("button", { name: "Cerrar diálogo password" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
