import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import Configuracion from "./Configuracion";

const contexto = vi.hoisted(() => ({
  role: "contador",
  isAdmin: false,
  isDirty: false,
  isSaving: false,
  handleSave: vi.fn(),
}));
vi.mock("@/hooks/shared/usePermissions", () => ({
  usePermissions: () => ({ isAdmin: contexto.isAdmin, canEmitirFactura: false, role: contexto.role }),
}));
vi.mock("@/features/configuracion", () => ({
  useConfiguracionState: () => ({
    s: { nombre: "Acme", subtitulo: "", rfc: "", direccion: "", email: "", telefono: "" },
    set: () => vi.fn(),
    isLoading: false,
    isError: false,
    isSaving: contexto.isSaving,
    isDirty: contexto.isDirty,
    handleSave: contexto.handleSave,
    cambioRemoto: false,
    recargarGuardada: vi.fn(),
  }),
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

beforeEach(() => {
  contexto.role = "contador";
  contexto.isAdmin = false;
  contexto.isDirty = false;
  contexto.isSaving = false;
  contexto.handleSave.mockReset();
});

it("ofrece Integraciones en Configuración a los roles habilitados", () => {
  const app = () => <MemoryRouter><Configuracion /></MemoryRouter>;
  const view = render(app());
  expect(screen.getByRole("link", { name: "Integraciones" })).toHaveAttribute("href", "/configuracion/integraciones");
  contexto.role = "ejecutivo_cobranza";
  view.rerender(app());
  expect(screen.queryByRole("link", { name: "Integraciones" })).toBeNull();
});

it("deshabilita Guardar Cambios sin cambios pendientes y guarda cuando está sucio", () => {
  contexto.role = "admin_org";
  contexto.isAdmin = true;
  const app = () => <MemoryRouter initialEntries={["/configuracion?tab=empresa"]}><Configuracion /></MemoryRouter>;
  const view = render(app());

  const saveBtn = screen.getByRole("button", { name: "Guardar Cambios" });
  expect(saveBtn).toBeDisabled();

  contexto.isDirty = true;
  view.rerender(app());
  expect(screen.getByRole("button", { name: "Guardar Cambios" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Guardar Cambios" }));
  expect(contexto.handleSave).toHaveBeenCalledOnce();
});
