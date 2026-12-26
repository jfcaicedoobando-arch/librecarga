import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TabPortalCliente from "../TabPortalCliente";
import { ClientUserMobileCard } from "../ClientUserMobileCard";

const mocks = vi.hoisted(() => ({ portal: vi.fn(), revoke: vi.fn(), resend: vi.fn() }));
vi.mock("@/features/cliente/hooks", () => ({
  useClientUsers: mocks.portal,
  useRevokeClientUser: () => ({ mutate: mocks.revoke, isPending: false }),
  useResendClientUserInvite: () => ({ mutate: mocks.resend, isPending: false }),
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
    const resendBtns = screen.getAllByRole("button", { name: /Reenviar invitación/i });
    expect(resendBtns.length).toBeGreaterThan(0);
    fireEvent.click(resendBtns[0]);
    expect(mocks.resend).toHaveBeenCalledWith({
      email: "cliente@ejemplo.test",
      cliente_id: "cli-1",
      organization_id: "org-1",
    });
    expect(screen.queryByRole("button", { name: /Revocar acceso/i })).not.toBeInTheDocument();
  });

  it("ejecuta revocar y renderiza último acceso antiguo en escritorio y móvil", () => {
    mocks.portal.mockReturnValue({
      data: [
        {
          id: "cu-2",
          email: "activo@ejemplo.test",
          email_confirmed_at: "2026-01-01T00:00:00Z",
          last_sign_in_at: "2026-01-01T10:00:00Z",
          created_at: "2026-01-01T00:00:00Z",
        },
      ],
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
    });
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
    fireEvent.click(screen.getAllByRole("button", { name: /Revocar acceso/i })[0]);
    expect(mocks.revoke).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog", { name: "¿Revocar acceso al portal?" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(mocks.revoke).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByRole("button", { name: /Revocar acceso/i })[0]);
    const dialog = screen.getByRole("alertdialog", { name: "¿Revocar acceso al portal?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Revocar acceso" }));
    expect(mocks.revoke).toHaveBeenCalledWith("cu-2", expect.objectContaining({ onSuccess: expect.any(Function) }));
    const callOptions = mocks.revoke.mock.calls[0][1] as { onSuccess: () => void };
    act(() => { callOptions.onSuccess(); });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    const onRevoke = vi.fn();
    render(
      <ClientUserMobileCard
        usuario={{
          id: "cu-3",
          email: "movil@ejemplo.test",
          email_confirmed_at: "2026-01-01T00:00:00Z",
          last_sign_in_at: "2026-01-01T10:00:00Z",
          created_at: "2026-01-01T00:00:00Z",
        } as never}
        canEdit
        canResend={false}
        canRevoke
        onResend={vi.fn()}
        onRevoke={onRevoke}
        resendPending={false}
        revokePending={false}
      />,
    );
    const allRevoke = screen.getAllByRole("button", { name: /Revocar acceso/i });
    fireEvent.click(allRevoke[allRevoke.length - 1]);
    expect(onRevoke).toHaveBeenCalledWith("cu-3");
  });
});
