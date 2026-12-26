import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import DemorasPendientes from "../DemorasPendientes";

const q = vi.hoisted(() => ({ error: false, cache: true, pendiente: false, retryFilas: vi.fn(), retryAvance: vi.fn(), mutate: vi.fn() }));
vi.mock("@/hooks/shared", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ isAdmin: true }) }));
vi.mock("../../hooks/useDemorasBandeja", () => ({
  useDemorasBandeja: () => ({
    query: { data: q.cache ? [{ id: "c", estado: "pendiente", tipo: "costo", monto: 100, moneda: "MXN", embarqueId: "e",
      expediente: "EXP", descripcion: "Demora de prueba", revision: "rev" }] : undefined,
      isLoading: q.pendiente, isError: q.error, isSuccess: !q.error && !q.pendiente, error: q.error ? Error("Fallo de consulta") : null,
      refetch: q.retryFilas },
    resumen: { data: q.cache ? { pendiente: 1, autorizada: 0, rechazada: 0, porcentaje: 0, total: 1 } : undefined,
      isSuccess: !q.error && !q.pendiente, refetch: q.retryAvance },
    mutation: { mutate: q.mutate, isPending: false },
  }),
}));
const page = () => <MemoryRouter><DemorasPendientes /></MemoryRouter>;
describe("Bandeja de demoras", () => {
  beforeEach(() => { Object.assign(q, { error: false, cache: true, pendiente: false }); vi.clearAllMocks(); });
  it("la primera carga y el error sin caché no inventan avance cero", () => {
    q.cache = false; q.pendiente = true;
    const view = render(page());
    expect(screen.queryByText("Avance de revisión")).toBeNull();
    q.pendiente = false; q.error = true; view.rerender(page());
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudieron cargar las demoras");
    expect(screen.queryByText("Avance de revisión")).toBeNull();
  });
  it("un fallo de actualización conserva el contexto, retira decisiones y permite reintentar", () => {
    const view = render(page());
    fireEvent.click(screen.getByRole("button", { name: "Autorizar" }));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    q.error = true; view.rerender(page());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByText("Demora de prueba")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Autorizar" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(q.retryFilas).toHaveBeenCalledOnce(); expect(q.retryAvance).toHaveBeenCalledOnce();
    q.error = false; view.rerender(page());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Autorizar" })).toBeEnabled();
  });
  it("DemorasPendientes agrupa por embarque, filtra por estado y confirma autorizar/rechazar", () => {
    q.mutate.mockImplementation((_args, opts: { onSettled?: () => void }) => { opts?.onSettled?.(); });
    render(page());
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Por embarque" }));
    fireEvent.click(screen.getByRole("tab", { name: "Por embarque" }));
    expect(screen.getByText("EXP")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("combobox", { name: "Estado de la demora" }));
    fireEvent.click(screen.getByRole("option", { name: "Todas" }));
    fireEvent.click(screen.getByRole("button", { name: "Autorizar" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    fireEvent.click(screen.getByRole("button", { name: "Autorizar" }));
    fireEvent.click(screen.getByRole("button", { name: "Autorizar demora" }));
    expect(q.mutate).toHaveBeenCalledWith(expect.objectContaining({ decision: "autorizar" }), expect.any(Object));
    fireEvent.click(screen.getByRole("button", { name: "Rechazar" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "No procede cargo" } });
    fireEvent.click(screen.getByRole("button", { name: "Rechazar demora" }));
    expect(q.mutate).toHaveBeenCalledWith(expect.objectContaining({ decision: "rechazar", motivo: "No procede cargo" }), expect.any(Object));
  });
});
