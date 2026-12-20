import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TabPortalCliente from "../TabPortalCliente";

const mocks = vi.hoisted(() => ({ portal: vi.fn() }));
vi.mock("@/features/cliente/hooks", () => ({
  useClientUsers: mocks.portal,
  useRevokeClientUser: () => ({ mutate: vi.fn(), isPending: false }),
  useResendClientUserInvite: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("../PortalInviteDialog", () => ({
  default: ({ open }: { open: boolean }) => (open ? <div>Dialogo invitación</div> : null),
}));

beforeEach(() => {
  mocks.portal.mockReturnValue({
    data: [
      {
        id: "cu-1",
        email: "cliente@ejemplo.test",
        email_confirmed_at: null,
        last_sign_in_at: null,
        created_at: "2026-01-01T00:00:00Z",
      },
    ],
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  });
});

describe("RBAC-H3 TabPortalCliente independent gating", () => {
  it("muestra solo Revocar cuando canInvite=false y canRevoke=true (ej. operador)", () => {
    render(
      <MemoryRouter>
        <TabPortalCliente
          clienteId="cli-1"
          organizationId="org-1"
          canEdit
          canInvite={false}
          canRevoke
        />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("button", { name: /^Invitar$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Reenviar invitación/i })).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Revocar acceso/i }).length).toBeGreaterThan(0);
  });

  it("muestra solo Invitar/Reenviar cuando canInvite=true y canRevoke=false", () => {
    render(
      <MemoryRouter>
        <TabPortalCliente
          clienteId="cli-1"
          organizationId="org-1"
          canEdit
          canInvite
          canRevoke={false}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("button", { name: /^Invitar$/i })).toBeVisible();
    expect(screen.getAllByRole("button", { name: /Reenviar invitación/i }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /Revocar acceso/i })).not.toBeInTheDocument();
  });
});
