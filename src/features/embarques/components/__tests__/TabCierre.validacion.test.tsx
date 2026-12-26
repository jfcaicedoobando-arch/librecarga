import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TabCierre } from "../TabCierre";

const mocks = vi.hoisted(() => ({
  almacenaje: vi.fn(),
  consulta: vi.fn(), historial: vi.fn(), cerrar: vi.fn(), reintentar: vi.fn(), reintentarHistorial: vi.fn(),
}));
vi.mock("@/features/almacenaje/hooks/useAlmacenajeOperacion", () => ({
  useAlmacenajeOperacion: mocks.almacenaje,
}));
vi.mock("@/features/embarques/hooks/useCierreEmbarque", () => ({
  useValidacionCierre: mocks.consulta,
  useCierreLog: mocks.historial,
  useCerrarEmbarque: () => ({ mutate: mocks.cerrar }),
  useReabrirEmbarque: () => ({}),
}));
vi.mock("@/features/embarques/hooks/useSinComisionEmbarque", () => ({
  useSinComisionEmbarque: () => ({}),
}));
vi.mock("@/hooks/shared/usePermissions", () => ({
  usePermissions: () => ({ canCerrarEmbarque: true, isAdmin: true, isSuperAdmin: false }),
}));

const resultadoOk = { puede_cerrar: true, checks: [] };
const vista = () => <MemoryRouter><TabCierre embarqueId="emb-1" estatus="Entregado" /></MemoryRouter>;

describe("validación vigente para cerrar el embarque", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.almacenaje.mockReturnValue({ data: null });
    mocks.historial.mockReturnValue({ data: [] });
  });

  it("indica qué falta en el almacén del embarque antes de cerrar", () => {
    mocks.consulta.mockReturnValue({ data: { puede_cerrar: false, checks: [] } });
    mocks.almacenaje.mockReturnValue({ data: { servicio: { fecha_ingreso_real: "2026-12-01" } } });
    render(vista());
    expect(mocks.almacenaje).toHaveBeenCalledWith("emb-1");
    expect(screen.getByText(/Falta confirmar/)).toHaveTextContent("salida real, cargos confirmados");
    expect(screen.getByRole("link", { name: "Ir a Almacenaje" })).toHaveAttribute("href", "/?tab=almacenaje");
    expect(screen.getByRole("button", { name: "Cerrar embarque" })).toBeDisabled();
  });

  it("distingue un error inicial, ofrece reintentar y habilita al obtener un resultado válido", () => {
    mocks.consulta.mockReturnValue({ isError: true, refetch: mocks.reintentar });
    const { rerender } = render(vista());
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudo verificar el checklist de cierre");
    expect(screen.queryByText("Sin datos.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cerrar embarque" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(mocks.reintentar).toHaveBeenCalledOnce();
    mocks.consulta.mockReturnValue({ data: resultadoOk });
    rerender(vista());
    expect(screen.getByRole("button", { name: "Cerrar embarque" })).toBeEnabled();
  });

  it("bloquea la confirmación abierta al revalidar y cuando falla con datos anteriores", () => {
    mocks.consulta.mockReturnValue({ data: resultadoOk });
    const { rerender } = render(vista());
    fireEvent.click(screen.getByRole("button", { name: "Cerrar embarque" }));
    const dialogo = within(screen.getByRole("dialog", { name: "Confirmar cierre del embarque" }));
    fireEvent.change(dialogo.getByLabelText("Confirmación"), { target: { value: "CERRAR" } });
    const confirmar = dialogo.getByRole("button", { name: "Cerrar embarque" });
    expect(confirmar).toBeEnabled();

    mocks.consulta.mockReturnValue({ data: resultadoOk, isFetching: true });
    rerender(vista());
    expect(confirmar).toBeDisabled();
    mocks.consulta.mockReturnValue({ data: resultadoOk, isError: true, refetch: mocks.reintentar });
    rerender(vista());
    expect(confirmar).toBeDisabled();
    fireEvent.click(confirmar);
    expect(mocks.cerrar).not.toHaveBeenCalled();
    fireEvent.click(dialogo.getByRole("button", { name: "Cancelar" }));
    fireEvent.click(screen.getByRole("button", { name: "Descartar" }));
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudo verificar el checklist de cierre");
    expect(screen.getByRole("button", { name: "Cerrar embarque" })).toBeDisabled();
  });

  it("distingue carga, error y vacío del historial y reintenta sólo esa consulta", () => {
    mocks.consulta.mockReturnValue({ data: resultadoOk, refetch: mocks.reintentar });
    mocks.historial.mockReturnValue({ isLoading: true });
    const { rerender } = render(vista());
    expect(screen.getByRole("status")).toHaveTextContent("Cargando historial de cierres");
    expect(screen.queryByText("Sin movimientos.")).not.toBeInTheDocument();

    mocks.historial.mockReturnValue({ isError: true, refetch: mocks.reintentarHistorial });
    rerender(vista());
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudo cargar el historial de cierres");
    expect(screen.queryByText("Sin movimientos.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(mocks.reintentarHistorial).toHaveBeenCalledOnce();
    expect(mocks.reintentar).not.toHaveBeenCalled();

    mocks.historial.mockReturnValue({ data: [] });
    rerender(vista());
    expect(screen.getByText("Sin movimientos.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("conserva los movimientos existentes cuando falla el refresco del historial", () => {
    mocks.consulta.mockReturnValue({ data: resultadoOk });
    mocks.historial.mockReturnValue({
      data: [{ id: "log-1", accion: "reabrir", created_at: "2026-10-06T12:00:00Z", motivo: "Revisión de prueba" }],
      isError: true, isFetching: true, refetch: mocks.reintentarHistorial,
    });
    render(vista());
    expect(screen.getByRole("alert")).toHaveTextContent("Se muestran los movimientos de la última consulta exitosa.");
    expect(screen.getByText("Revisión de prueba")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reintentando…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cerrar embarque" })).toBeEnabled();
  });
});
