import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { it, expect, vi } from "vitest";
import AdminDashboard from "../AdminDashboard";

vi.mock("@/features/admin/hooks", () => ({
  useAdminDashboardStats: () => ({ data: { totalOrgs: 2, totalUsers: 4 } }),
  useAdminOrgActivity: () => ({ data: [] }),
  useAdminRecentOrgs: () => ({ data: [
    { id: "a", nombre: "Norte", plan: null, created_at: null },
    { id: "b", nombre: "Sur", plan: "Pro", created_at: "2026-08-12T20:00:00Z" },
  ] }),
}));

it("mantiene el acceso a organizaciones sin plan o fecha y muestra los datos disponibles", () => {
  render(<MemoryRouter><AdminDashboard /></MemoryRouter>);
  expect(screen.getByRole("link", { name: /Norte Sin plan · —/ })).toHaveAttribute("href", "/admin/organizaciones/a");
  expect(screen.getByRole("link", { name: /Sur Pro/ })).toHaveTextContent("2026");
});
