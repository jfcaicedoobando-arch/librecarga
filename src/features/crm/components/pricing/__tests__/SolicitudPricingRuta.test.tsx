import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { SolicitudPricingRuta } from "../SolicitudPricingRuta";
import type { DatosSolicitud } from "../SolicitudPricingCampos";

vi.mock("@/features/catalogos/hooks", () => ({
  usePuertos: () => ({ data: [
    { id: "p1", code: "MXZLO", name: "Manzanillo", country: "México" },
    { id: "p2", code: "CNSHA", name: "Shanghái", country: "China" },
  ] }),
}));
vi.mock("../CampoPuerto", () => ({
  CampoPuerto: ({ id, label, onChange }: { id: string; label: string; onChange: (v: string | null) => void }) => (
    <button type="button" data-testid={id} onClick={() => onChange("MXZLO - Manzanillo")}>{label}</button>
  ),
}));

describe("SolicitudPricingRuta", () => {
  it("actualiza pol, pod, fecha tentativa de carga y entrega en ruta marítima", () => {
    const set = vi.fn();
    const datos = {
      servicio: "Marítimo", origen: "México", destino: "China",
      pol: null, pod: null, fecha_tentativa_carga: null, delivery: null,
    } as unknown as DatosSolicitud;
    render(<SolicitudPricingRuta datos={datos} set={set} />);

    fireEvent.click(screen.getByTestId("pr-pol"));
    expect(set).toHaveBeenCalledWith("pol", "MXZLO - Manzanillo");
    fireEvent.click(screen.getByTestId("pr-pod"));
    expect(set).toHaveBeenCalledWith("pod", "MXZLO - Manzanillo");

    const carga = screen.getByLabelText("Fecha tentativa de carga");
    fireEvent.change(carga, { target: { value: "15/11/2026" } });
    expect(set).toHaveBeenCalledWith("fecha_tentativa_carga", "2026-11-15");

    const entrega = screen.getByLabelText("Entrega");
    fireEvent.change(entrega, { target: { value: "Puerta" } });
    expect(set).toHaveBeenCalledWith("delivery", "Puerta");
  });
});
