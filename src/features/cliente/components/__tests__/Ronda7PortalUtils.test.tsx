import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { diasDesde, renderUltimoAcceso } from "../portalUsuarioUtils";
import { RevokePortalDialog } from "../RevokePortalDialog";
import TabPortalCliente from "../TabPortalCliente";

const state = vi.hoisted(() => ({ revoke: vi.fn(), resend: vi.fn() }));

vi.mock("@/hooks/shared", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/hooks/shared")>();
  return { ...mod, useIsMobile: () => true };
});
vi.mock("@/features/cliente/hooks", () => ({
  useClientUsers: () => ({
    data: [{
      id: "cu-mob",
      email: "movil-r7@ejemplo.test",
      email_confirmed_at: "2026-01-01T00:00:00Z",
      last_sign_in_at: null,
      created_at: "2026-01-01T00:00:00Z",
    }],
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
  useRevokeClientUser: () => ({ mutate: state.revoke, isPending: false }),
  useResendClientUserInvite: () => ({ mutate: state.resend, isPending: false }),
}));
vi.mock("../PortalInviteDialog", () => ({ default: () => null }));

describe("Ronda7 portal de cliente helpers y diálogo", () => {
  it("portalUsuarioUtils maneja fechas nulas y presentes", () => {
    expect(diasDesde(null)).toBeNull();
    expect(renderUltimoAcceso(null)).toEqual({ text: "Nunca", muted: true });
    expect(renderUltimoAcceso("2026-01-01T10:00:00Z").muted).toBe(true);
  });

  it("RevokePortalDialog evita cerrar mientras isPending es true", () => {
    const onClose = vi.fn();
    render(
      <RevokePortalDialog
        usuario={{
          id: "cu-p",
          email: "pendiente@ejemplo.test",
          email_confirmed_at: null,
          last_sign_in_at: null,
          created_at: "2026-01-01T00:00:00Z",
        } as never}
        isPending
        onClose={onClose}
        onConfirm={vi.fn()}
      />,
    );
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("TabPortalCliente abre RevokePortalDialog desde la tarjeta móvil", () => {
    render(
      <MemoryRouter>
        <TabPortalCliente clienteId="cli-1" organizationId="org-1" canEdit canInvite={false} canRevoke />
      </MemoryRouter>,
    );
    expect(screen.getByText("movil-r7@ejemplo.test")).toHaveClass("font-mono");
    fireEvent.click(screen.getByRole("button", { name: "Revocar acceso" }));
    const dialog = screen.getByRole("alertdialog", { name: "¿Revocar acceso al portal?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Revocar acceso" }));
    expect(state.revoke).toHaveBeenCalledWith("cu-mob", expect.objectContaining({ onSuccess: expect.any(Function) }));
  });
});
