import { describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router";
import { render, screen } from "@testing-library/react";

const useAuthMock = vi.fn();
vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: () => useAuthMock() }));

import { BrokerProtectedRoute } from "../BrokerProtectedRoute";

function renderAtBroker() {
  return render(
    <MemoryRouter initialEntries={["/broker"]}>
      <Routes>
        <Route path="/login" element={<div>LoginPage</div>} />
        <Route path="/" element={<div>HomePage</div>} />
        <Route path="/broker" element={<BrokerProtectedRoute><div>BrokerPortal</div></BrokerProtectedRoute>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("BrokerProtectedRoute", () => {
  it("redirige a /login cuando no hay usuario", () => {
    useAuthMock.mockReturnValue({ user: null, role: null, loading: false, profileError: null, refreshProfile: vi.fn() });
    renderAtBroker();
    expect(screen.getByText("LoginPage")).toBeTruthy();
  });

  it("muestra error recuperable cuando profileError existe", () => {
    useAuthMock.mockReturnValue({
      user: { id: "u1" }, role: null, loading: false, profileError: new Error("timeout"),
      refreshProfile: vi.fn().mockResolvedValue(undefined),
    });
    renderAtBroker();
    expect(screen.getByText("No pudimos verificar tus permisos")).toBeTruthy();
  });

  it("redirige a / a roles distintos de broker y permite broker", () => {
    useAuthMock.mockReturnValue({ user: { id: "u1" }, role: "admin_org", loading: false, profileError: null, refreshProfile: vi.fn() });
    const { unmount } = renderAtBroker();
    expect(screen.getByText("HomePage")).toBeTruthy();
    unmount();

    useAuthMock.mockReturnValue({ user: { id: "u2" }, role: "broker", loading: false, profileError: null, refreshProfile: vi.fn() });
    renderAtBroker();
    expect(screen.getByText("BrokerPortal")).toBeTruthy();
  });
});
