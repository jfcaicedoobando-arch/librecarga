import { MemoryRouter, Route, Routes } from "react-router";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import FacturaDetalle from "../FacturaDetalle";

const h = vi.hoisted(() => ({ datos: vi.fn() }));
vi.mock("@/lib/contexts/BreadcrumbContext", () => ({ useRegisterBreadcrumbLabel: vi.fn() }));
vi.mock("@/hooks/shared", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("../../hooks/useAutoAbrirTimbrar", () => ({ useAutoAbrirTimbrar: vi.fn() }));
vi.mock("../../hooks/useVolverAFacturaOriginal", () => ({ useVolverAFacturaOriginal: () => ({}) }));
vi.mock("../../hooks/useFacturaDetalleDialogs", () => ({ useFacturaDetalleDialogs: () => ({}) }));
vi.mock("../../hooks/useFacturaDetalleController", () => ({ useFacturaDetalleController: h.datos }));
vi.mock("../../components/detalle/FacturaDetalleView", () => ({
  FacturaDetalleView: ({ permisos }: { permisos: { puedeRevisarRep: boolean } }) =>
    <p>{permisos.puedeRevisarRep ? "Revisión fiscal" : "Cobro de consulta"}</p>,
}));

it.each([true, false])("el enlace directo al cobro conserva el permiso de revisión %s", permiso => {
  const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  h.datos.mockReturnValueOnce({ flags: {}, factura: { id, numero: "F956" }, canEdit: true, puedeRevisarRep: permiso });
  render(<MemoryRouter initialEntries={["/facturacion/" + id + "?tab=cobros#cobro-pago"]}>
    <Routes><Route path="/facturacion/:id" element={<FacturaDetalle />} /></Routes>
  </MemoryRouter>);
  expect(h.datos).toHaveBeenCalledWith(id);
  expect(screen.getByText(permiso ? "Revisión fiscal" : "Cobro de consulta")).toBeVisible();
});
