import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import LeadDatosCard from "../LeadDatosCard";
import type { LeadEditForm } from "@/features/crm/hooks";

vi.mock("@/features/crm/hooks", () => ({
  LEAD_FUENTES: ["web", "referido"],
  LEAD_ESTADOS_MANUALES: ["nuevo", "contactado"],
  LEAD_ESTADO_DERIVADO_AYUDA: "Administrado por el ERP.",
  esEstadoDerivado: (estado: string) => estado === "prospecto",
}));

const baseForm: LeadEditForm = {
  empresa: "Acme SA",
  contacto: "Ana",
  email: "ana@acme.mx",
  telefono: "5512345678",
  ciudad: "CDMX",
  pais: "México",
  interes_modo: "Marítimo",
  fuente: "web",
  estado: "nuevo",
  score: 3,
  notas: "",
};

describe("LeadDatosCard", () => {
  it("asocia Label htmlFor a Origen y Estado manual y permite cambiar ambos", () => {
    const set = vi.fn();
    render(
      <LeadDatosCard form={baseForm} set={set} canEdit dirty={false} isSaving={false} onSave={vi.fn()} />,
    );
    const origen = screen.getByLabelText("Origen");
    fireEvent.keyDown(origen, { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("option", { name: "referido" }));
    expect(set).toHaveBeenCalledWith("fuente", "referido");

    const estado = screen.getByLabelText("Estado");
    fireEvent.keyDown(estado, { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("option", { name: "contactado" }));
    expect(set).toHaveBeenCalledWith("estado", "contactado");
  });
});
