import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { SolicitudPricingCampos } from "../SolicitudPricingCampos";

vi.mock("@/features/catalogos/hooks", () => ({
  usePuertos: () => ({ data: [] }), useTiposContenedor: () => ({ data: [] }),
}));
vi.mock("@/features/crm/hooks/usePricingCrm", () => ({ useUsuariosOrgCrm: () => ({ data: [] }) }));

it("la fecha obligatoria conserva texto al editarse y los campos opcionales se vacían a null", () => {
  const set = vi.fn();
  render(<SolicitudPricingCampos set={set} datos={{
    solicitante_id: "u", fecha: "2026-10-01", cliente: "Cliente", complejidad: "media",
  }} />);
  fireEvent.change(screen.getByLabelText(/^Fecha\s*\*?$/), { target: { value: "2026-11-03" } });
  expect(set).toHaveBeenCalledWith("fecha", "2026-11-03");
  fireEvent.change(screen.getByLabelText(/^Fecha\s*\*?$/), { target: { value: "" } });
  expect(set).toHaveBeenCalledWith("fecha", "");
  fireEvent.change(screen.getByLabelText(/^Cliente\b/), { target: { value: "" } });
  expect(set).toHaveBeenCalledWith("cliente", null);
});
