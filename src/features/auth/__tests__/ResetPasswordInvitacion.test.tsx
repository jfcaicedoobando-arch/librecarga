/**
 * Enlace de invitación al portal: `/reset-password?origen=invitacion` debe
 * pedir *crear* la contraseña (no "restablecer") y, al guardarla, anunciar el
 * envío al portal en vez del login.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import ResetPassword from "@/features/auth/routes/ResetPassword";

const updateUserPasswordMock = vi.fn();
const signOutCurrentSessionMock = vi.fn(async () => {});
const fetchUserContextMock = vi.fn(async () => null as { role: string | null; orgRole: string | null } | null);

vi.mock("@/features/auth/services", () => ({
  subscribeToAuthChanges: () => ({ unsubscribe: vi.fn() }),
  getCurrentSession: async () => ({ user: { id: "u1" } }),
  updateUserPassword: (p: string) => {
    updateUserPasswordMock(p);
    return Promise.resolve();
  },
  signOutCurrentSession: () => signOutCurrentSessionMock(),
  fetchUserContext: () => fetchUserContextMock(),
  resolveLandingRoute: (role: string | null) => (role === "cliente" ? "/portal" : "/inicio"),
}));

const authMock: { role: string | null; loading: boolean } = { role: "cliente", loading: false };
vi.mock("@/lib/contexts/AuthContext", () => ({
  useAuth: () => ({ role: authMock.role, effectiveRole: authMock.role, user: { id: "u1" }, loading: authMock.loading }),
}));

function renderReset(search: string) {
  return render(
    <MemoryRouter initialEntries={[`/reset-password${search}`]}>
      <Routes>
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/portal" element={<div>PORTAL CLIENTE</div>} />
        <Route path="/login" element={<div>PANTALLA LOGIN</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("ResetPassword · origen=invitacion", () => {
  beforeEach(() => {
    updateUserPasswordMock.mockClear();
    signOutCurrentSessionMock.mockClear();
    fetchUserContextMock.mockReset();
    fetchUserContextMock.mockResolvedValue(null);
    authMock.role = "cliente";
    authMock.loading = false;
  });

  it("muestra el copy de creación de contraseña", async () => {
    renderReset("?origen=invitacion");
    expect(await screen.findByText(/Crea tu contraseña/i)).toBeInTheDocument();
    expect(
      await screen.findByText(/Define la contraseña con la que entrarás a tu portal/i),
    ).toBeInTheDocument();
  });

  it("sin el parámetro conserva el copy de restablecimiento", async () => {
    renderReset("");
    expect(await screen.findByText(/Restablecer contraseña/i)).toBeInTheDocument();
    expect(await screen.findByText(/Ingresa tu nueva contraseña/i)).toBeInTheDocument();
  });

  it("tras guardar la contraseña anuncia el envío al portal", async () => {
    renderReset("?origen=invitacion");
    const pwd = await screen.findByLabelText(/^Nueva contraseña$/i);
    fireEvent.change(pwd, { target: { value: "Contrasena#2026" } });
    fireEvent.change(screen.getByLabelText(/Confirmar contraseña/i), {
      target: { value: "Contrasena#2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Actualizar contraseña/i }));

    await waitFor(() =>
      expect(updateUserPasswordMock).toHaveBeenCalledWith("Contrasena#2026"),
    );
    expect(signOutCurrentSessionMock).not.toHaveBeenCalled();
    expect(await screen.findByText(/Te llevaremos a tu portal/i)).toBeInTheDocument();
  });

  it("en restablecimiento cierra la sesión de recuperación antes de navegar al login", async () => {
    renderReset("");
    const pwd = await screen.findByLabelText(/^Nueva contraseña$/i);
    fireEvent.change(pwd, { target: { value: "Contrasena#2026" } });
    fireEvent.change(screen.getByLabelText(/Confirmar contraseña/i), {
      target: { value: "Contrasena#2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Actualizar contraseña/i }));

    await waitFor(() => expect(signOutCurrentSessionMock).toHaveBeenCalledTimes(1));
  });

  it("en invitación resuelve el rol con fetchUserContext si auth sigue cargando", async () => {
    authMock.role = null;
    authMock.loading = true;
    fetchUserContextMock.mockResolvedValueOnce({ role: "cliente", orgRole: null });
    renderReset("?origen=invitacion");
    const pwd = await screen.findByLabelText(/^Nueva contraseña$/i);
    fireEvent.change(pwd, { target: { value: "Contrasena#2026" } });
    fireEvent.change(screen.getByLabelText(/Confirmar contraseña/i), {
      target: { value: "Contrasena#2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Actualizar contraseña/i }));

    await waitFor(() => expect(fetchUserContextMock).toHaveBeenCalledTimes(1));
  });
});
