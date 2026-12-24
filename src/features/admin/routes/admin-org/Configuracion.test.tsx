import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import Configuracion from "./Configuracion";

const contexto = vi.hoisted(() => ({ role: "contador" }));
vi.mock("@/hooks/shared/usePermissions", () => ({
  usePermissions: () => ({ isAdmin: false, canEmitirFactura: false, role: contexto.role }),
}));
vi.mock("@/features/configuracion", () => ({
  useConfiguracionState: () => ({ s: {}, set: vi.fn(), isLoading: false, isError: false }),
  TabEmpresa: () => null,
  OrgInfoCard: () => null,
  TabFacturacion: () => null,
  TabCatalogos: () => null,
  TabOperaciones: () => null,
  TabCompras: () => null,
  TabComercial: () => null,
  MargenMinimoCard: () => null,
}));
vi.mock("@/features/admin/components/TabExportar", () => ({ default: () => null }));

it("ofrece Integraciones en Configuración a los roles habilitados", () => {
  const app = () => <MemoryRouter><Configuracion /></MemoryRouter>;
  const view = render(app());
  expect(screen.getByRole("link", { name: "Integraciones" })).toHaveAttribute("href", "/configuracion/integraciones");
  contexto.role = "ejecutivo_cobranza";
  view.rerender(app());
  expect(screen.queryByRole("link", { name: "Integraciones" })).toBeNull();
});
