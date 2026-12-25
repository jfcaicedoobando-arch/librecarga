import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TabAlmacenajeEmbarque } from "../TabAlmacenajeEmbarque";

const { useOperacion, useMutaciones, mutateIngreso } = vi.hoisted(() => ({
  useOperacion: vi.fn(),
  useMutaciones: vi.fn(),
  mutateIngreso: vi.fn(),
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
      salida: { isPending: false, mutate: vi.fn() },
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
});
