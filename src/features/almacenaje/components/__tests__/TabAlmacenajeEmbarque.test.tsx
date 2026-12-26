import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TabAlmacenajeEmbarque } from "../TabAlmacenajeEmbarque";

const { useOperacion, useMutaciones, mutateIngreso, mutateSalida } = vi.hoisted(() => ({
  useOperacion: vi.fn(),
  useMutaciones: vi.fn(),
  mutateIngreso: vi.fn(),
  mutateSalida: vi.fn(),
}));

vi.mock("../../hooks/useAlmacenajeOperacion", () => ({
  useAlmacenajeOperacion: useOperacion,
  useAlmacenajeMutaciones: useMutaciones,
}));

describe("TabAlmacenajeEmbarque · fecha de ingreso", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useMutaciones.mockReturnValue({
      ingreso: { isPending: false, mutate: mutateIngreso },
      salida: { isPending: false, mutate: mutateSalida },
      cargos: { isPending: false, mutate: vi.fn() },
    });
  });

  it("permite actualizar la fecha real de ingreso y enviarla al confirmar", () => {
    useOperacion.mockReturnValue({
      isLoading: false,
      isError: false,
      data: {
        servicio: {
          id: "alm-1",
          fecha_ingreso_estimada: "2026-10-01",
          fecha_ingreso_real: null,
          fecha_salida_estimada: null,
          fecha_salida_real: null,
          cantidad_unidades: 4,
          unidad_cobro: "tarima",
          periodicidad: "Diaria",
          cargos_confirmados_at: null,
        },
        tarifa: { proveedor: "Almacén Central", unidad: "tarima", periodicidad: "Diaria" },
        salidas: [],
        cargos: null,
      },
    });

    render(<TabAlmacenajeEmbarque embarqueId="emb-1" />);
    const input = screen.getByLabelText("Fecha real de ingreso");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "05/10/2026" } });
    fireEvent.blur(input);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar ingreso" }));

    expect(mutateIngreso).toHaveBeenCalledOnce();
    expect(mutateIngreso).toHaveBeenCalledWith({
      servicioId: "alm-1",
      fecha: "2026-10-05",
    });
  });

  it("permite capturar motivo, cancelar y confirmar el rechazo de una solicitud de salida", () => {
    useOperacion.mockReturnValue({
      isLoading: false,
      isError: false,
      data: {
        servicio: {
          id: "alm-1",
          fecha_ingreso_estimada: "2026-10-01",
          fecha_ingreso_real: "2026-10-02",
          fecha_salida_estimada: null,
          fecha_salida_real: null,
          cantidad_unidades: 4,
          unidad_cobro: "tarima",
          periodicidad: "Diaria",
          cargos_confirmados_at: null,
        },
        tarifa: { proveedor: "Almacén Central", unidad: "tarima", periodicidad: "Diaria" },
        salidas: [{
          id: "sal-1",
          fecha_solicitada: "2026-10-08",
          estado: "solicitada",
          comentario: null,
          motivo_rechazo: null,
        }],
        cargos: null,
      },
    });

    render(<TabAlmacenajeEmbarque embarqueId="emb-1" />);
    const motivo = screen.getByLabelText("Motivo si se rechaza");
    fireEvent.change(motivo, { target: { value: "Falta documentación" } });

    fireEvent.click(screen.getByRole("button", { name: "Rechazar solicitud" }));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Rechazar solicitud" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar rechazo" }));
    expect(mutateSalida).toHaveBeenCalledWith(
      { salidaId: "sal-1", decision: "rechazada", fechaReal: null, motivo: "Falta documentación" },
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    );
    const callbacks = mutateSalida.mock.calls[0][1] as { onSuccess: () => void };
    act(() => callbacks.onSuccess());
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(motivo).toHaveValue("");
  });
});
