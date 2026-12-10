import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { MiOperacionSection } from "../MiOperacionSection";

const { documentos, tracking } = vi.hoisted(() => ({ documentos: vi.fn(), tracking: vi.fn() }));
vi.mock("@/features/dashboard/hooks", () => ({
  useDocsFaltantesOperador: documentos,
  useSinTrackingOperador: tracking,
}));

const embarque = {
  id: "e", expediente: "EXP", cliente_nombre: "Cliente", modo: "Marítimo", tipo: "Importación",
  estado: "Arribo", estadoReal: "Arribo", eta: null, etd: null, operador: "op", created_at: "2026-12-01",
};
const alertas = Array.from({ length: 7 }, (_, i) => ({
  ...embarque, id: String(i), expediente: "EXP-" + i, diasDemora: 6, diasDesdeEta: 13,
}));

beforeEach(() => {
  documentos.mockReturnValue({ data: [] });
  tracking.mockReturnValue({ data: [] });
});

it("RO-006 cuenta siete expedientes únicos aunque sólo muestre cinco filas", () => {
  render(<MemoryRouter><MiOperacionSection alertasDemora={alertas}
    proximosArribos={[{ ...alertas[0], diasRestantes: 1 }]} isLoading={false} /></MemoryRouter>);
  expect(screen.getByLabelText("7 elementos")).toBeVisible();
  expect(screen.getAllByRole("button", { name: /confirmar arribo/i })).toHaveLength(5);
});

it("RO-007 conserva el error de documentos aun sin otras alertas y se recupera sin recargar", () => {
  const refetch = vi.fn();
  documentos.mockReturnValue({ isError: true, refetch });
  const vista = () => <MemoryRouter><MiOperacionSection alertasDemora={[]} proximosArribos={[]} isLoading={false} /></MemoryRouter>;
  const view = render(vista());
  const error = screen.getByRole("alert");
  expect(error).toHaveTextContent(/documentos faltantes/);
  fireEvent.click(within(error).getByRole("button", { name: "Reintentar" }));
  expect(refetch).toHaveBeenCalledOnce();
  documentos.mockReturnValue({ data: [{ ...embarque, pendientes: 3 }] });
  view.rerender(vista());
  expect(screen.getByText("Docs faltantes")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("RO-007 el error de tracking no oculta la cola documental ni usa una lista anterior", () => {
  const refetch = vi.fn();
  documentos.mockReturnValue({ data: [{ ...embarque, pendientes: 3 }] });
  tracking.mockReturnValue({ isError: true, data: [{ ...embarque, expediente: "ANTERIOR" }], refetch });
  render(<MemoryRouter><MiOperacionSection alertasDemora={[]} proximosArribos={[]} isLoading={false} /></MemoryRouter>);
  expect(screen.getByText("Docs faltantes")).toBeVisible();
  expect(screen.queryByText("ANTERIOR")).toBeNull();
  const error = screen.getByRole("alert");
  expect(error).toHaveTextContent(/sin tracking reciente/);
  fireEvent.click(within(error).getByRole("button", { name: "Reintentar" }));
  expect(refetch).toHaveBeenCalledOnce();
});
