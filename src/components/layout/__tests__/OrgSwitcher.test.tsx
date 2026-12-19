import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OrgSwitcher } from "../OrgSwitcher";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  setActiveOrganization: vi.fn(),
  clearActiveOrganization: vi.fn(),
}));

vi.mock("react-router", () => ({
  useNavigate: () => mocks.navigate,
}));

vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => <div data-testid="trigger">{children}</div>,
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) => (
    <button type="button" onClick={onClick}>{children}</button>
  ),
}));

vi.mock("@/lib/contexts/OrganizationContext", () => ({
  useOrganization: () => ({
    organization: { id: "org-1", nombre: "Org Uno" },
    organizations: [
      { id: "org-1", nombre: "Org Uno" },
      { id: "org-2", nombre: "Org Dos" },
    ],
    setActiveOrganization: mocks.setActiveOrganization,
    clearActiveOrganization: mocks.clearActiveOrganization,
    isSuperAdmin: true,
  }),
}));

describe("OrgSwitcher", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("navega a /inicio al cambiar a una organización", async () => {
    mocks.setActiveOrganization.mockResolvedValueOnce(true);
    render(<OrgSwitcher />);
    fireEvent.click(screen.getByRole("button", { name: /Org Dos/ }));
    await waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith("/inicio", { replace: true }),
    );
  });

  it("navega a /admin al salir al tablero de plataforma", async () => {
    mocks.clearActiveOrganization.mockResolvedValueOnce(true);
    render(<OrgSwitcher />);
    fireEvent.click(screen.getByRole("button", { name: /Plataforma · Libre Carga/ }));
    await waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith("/admin", { replace: true }),
    );
  });

  it("no navega si el cambio de organización falla", async () => {
    mocks.setActiveOrganization.mockResolvedValueOnce(false);
    render(<OrgSwitcher />);
    fireEvent.click(screen.getByRole("button", { name: /Org Dos/ }));
    await waitFor(() => expect(mocks.setActiveOrganization).toHaveBeenCalledWith("org-2"));
    expect(mocks.navigate).not.toHaveBeenCalled();
  });
});
