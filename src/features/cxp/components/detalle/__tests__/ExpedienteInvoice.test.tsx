import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { ExpedienteInvoice } from "../ExpedienteInvoice";

const mockHook = vi.hoisted(() => ({
  consulta: { isError: false, isPending: false, data: undefined as Record<string, unknown> | undefined },
  guardar: { mutate: vi.fn(), isPending: false, isError: false, isSuccess: false },
}));

vi.mock("../../../hooks/useExpedienteInvoice", () => ({
  useExpedienteInvoice: () => mockHook,
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockHook.consulta = {
    isError: false,
    isPending: false,
    data: {
      id: "inv-1",
      pais: "CHN",
      identificacion: "TAX-1",
      beneficiario: "ACME",
      transporte: "BL-1",
      fin_servicio: "2026-10-03",
      comprobante: "POD-1",
      remesa: "",
      notas: "",
    },
  };
  mockHook.guardar = { mutate: vi.fn(), isPending: false, isError: false, isSuccess: false };
});

describe("ExpedienteInvoice", () => {
  it("muestra error y estado de carga con alertas y skeleton", () => {
    mockHook.consulta = { isError: true, isPending: false, data: undefined };
    const { rerender } = render(<ExpedienteInvoice id="f-1" editar org="org-1" />);
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudo consultar el expediente");

    mockHook.consulta = { isError: false, isPending: true, data: undefined };
    rerender(<ExpedienteInvoice id="f-1" editar org="org-1" />);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("usa DatePickerMx en DD/MM/AAAA, bloquea fecha inválida y envía ISO al guardar", () => {
    render(<ExpedienteInvoice id="f-1" editar org="org-1" />);
    const fin = screen.getByLabelText("Fin efectivo del servicio");
    expect(fin).toHaveValue("03/10/2026");

    fireEvent.change(fin, { target: { value: "99/99/2026" } });
    fireEvent.blur(fin);
    expect(screen.getByRole("button", { name: "Guardar versión" })).toBeDisabled();

    fireEvent.change(fin, { target: { value: "15/10/2026" } });
    fireEvent.blur(fin);
    fireEvent.click(screen.getByRole("button", { name: "Guardar versión" }));
    expect(mockHook.guardar.mutate).toHaveBeenCalledWith(expect.objectContaining({
      pais: "CHN",
      fin_servicio: "2026-10-15",
    }));
  });

  it("muestra alertas de error y éxito al guardar", () => {
    mockHook.guardar.isError = true;
    const { rerender } = render(<ExpedienteInvoice id="f-1" editar org="org-1" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Revisa permisos");

    mockHook.guardar = { mutate: vi.fn(), isPending: false, isError: false, isSuccess: true };
    rerender(<ExpedienteInvoice id="f-1" editar org="org-1" />);
    expect(screen.getByRole("status")).toHaveTextContent("Versión guardada.");
  });
});
