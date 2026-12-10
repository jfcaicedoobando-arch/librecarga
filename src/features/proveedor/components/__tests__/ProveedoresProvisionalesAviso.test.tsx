import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import { ProveedoresProvisionalesAviso } from "../ProveedoresProvisionalesAviso";

const provisionales = vi.hoisted(() => vi.fn());
vi.mock("../../hooks/useProveedoresProvisionales", () => ({ useProveedoresProvisionales: provisionales }));

it("FIN-H04 cuenta y permite abrir el proveedor 51 sin truncar la cola", () => {
  const filas = Array.from({ length: 51 }, (_, i) => ({ id: String(i + 1), nombre: "Agente " + (i + 1) }));
  provisionales.mockReturnValue({ data: filas.slice(0, 50) });
  const aviso = <ProveedoresProvisionalesAviso />;
  const { rerender } = render(<MemoryRouter>{aviso}</MemoryRouter>);
  expect(screen.getByText("Provisionales por aprobar (50)")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Mostrar más proveedores" })).not.toBeInTheDocument();
  provisionales.mockReturnValue({ data: filas });
  rerender(<MemoryRouter><ProveedoresProvisionalesAviso /></MemoryRouter>);
  expect(screen.getByText("Provisionales por aprobar (51)")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Mostrar más proveedores" }));
  expect(screen.getByRole("link", { name: "Agente 51" })).toHaveAttribute("href", "/proveedores/51");
});
