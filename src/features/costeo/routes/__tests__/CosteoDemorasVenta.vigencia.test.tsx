import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CosteoDemorasVenta from "../CosteoDemorasVenta";

const { crear, state } = vi.hoisted(() => ({
  crear: vi.fn(),
  state: {
    mobile: false,
    tarifas: [] as Array<{
      id: string;
      tipo_contenedor_id: string;
      desde_dia: number;
      hasta_dia: number | null;
      monto_por_dia_usd: number;
      vigente_desde: string;
      vigente_hasta: string | null;
      notas: string | null;
    }>,
  },
}));

vi.mock("@/hooks/shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/shared")>()),
  useIsMobile: () => state.mobile,
}));

vi.mock("@/features/costeo/hooks/useDemorasVenta", () => ({
  useDemorasVenta: () => ({ data: state.tarifas, isLoading: false, isError: false }),
  useDemorasVentaMutations: () => ({
    crear: { mutateAsync: crear, isPending: false },
    eliminar: { isPending: false, mutate: vi.fn() },
  }),
}));

vi.mock("@/features/catalogos/hooks", () => ({
  useTiposContenedor: () => ({ data: [{ id: "20", code: "20DV", name: "20 pies" }] }),
}));

async function abrirNuevaTarifa() {
  render(<MemoryRouter><CosteoDemorasVenta /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "Nueva tarifa" }));
  fireEvent.keyDown(screen.getByRole("combobox", { name: /Tipo de contenedor/ }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: "20DV" }));
  return {
    desde: screen.getByRole("textbox", { name: /Vigencia desde/ }),
    hasta: screen.getByRole("textbox", { name: "Vigencia hasta" }),
    guardar: screen.getByRole("button", { name: "Guardar" }),
  };
}

beforeEach(() => {
  crear.mockReset();
  crear.mockResolvedValue(undefined);
  state.mobile = false;
  state.tarifas = [];
});

describe("Vigencia de tarifa de venta de demoras", () => {
  it("impide guardar un rango invertido y permite corregirlo al mismo día", async () => {
    const { desde, hasta, guardar } = await abrirNuevaTarifa();
    fireEvent.change(desde, { target: { value: "20/03/2026" } });
    fireEvent.change(hasta, { target: { value: "19/03/2026" } });

    expect(hasta).toHaveAttribute("aria-invalid", "true");
    expect(hasta).toHaveAccessibleDescription(expect.stringContaining("El fin debe ser igual o posterior al inicio de la vigencia."));
    expect(guardar).toBeDisabled();
    fireEvent.submit(hasta.closest("form")!);
    expect(crear).not.toHaveBeenCalled();

    act(() => hasta.focus());
    fireEvent.keyDown(hasta, { key: "F4" });
    const calendario = within(await screen.findByRole("grid", { name: "marzo 2026" }));
    expect(calendario.getByRole("button", { name: /19 de marzo de 2026/ })).toBeDisabled();
    const mismoDia = calendario.getByRole("button", { name: /20 de marzo de 2026/ });
    expect(mismoDia).toBeEnabled();
    fireEvent.keyDown(hasta, { key: "F4" });
    fireEvent.change(hasta, { target: { value: "20/03/2026" } });
    fireEvent.keyDown(hasta, { key: "Enter" });
    expect(hasta).toHaveValue("20/03/2026");
    expect(hasta).not.toHaveAttribute("aria-invalid");
    expect(guardar).toBeEnabled();
    fireEvent.click(guardar);
    await waitFor(() => expect(crear).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      vigente_desde: "2026-03-20", vigente_hasta: "2026-03-20",
    })));
  });

  it("requiere el inicio y guarda una tarifa sin fin cuando se corrige", async () => {
    const { desde, guardar } = await abrirNuevaTarifa();
    fireEvent.change(desde, { target: { value: "" } });
    expect(desde).toHaveAttribute("aria-invalid", "true");
    expect(desde).toHaveAccessibleDescription(expect.stringContaining("Captura el inicio de la vigencia."));
    expect(guardar).toBeDisabled();
    fireEvent.submit(desde.closest("form")!);
    expect(crear).not.toHaveBeenCalled();

    fireEvent.change(desde, { target: { value: "20/03/2026" } });
    expect(desde).not.toHaveAttribute("aria-invalid");
    expect(guardar).toBeEnabled();
    fireEvent.click(guardar);
    await waitFor(() => expect(crear).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      vigente_desde: "2026-03-20", vigente_hasta: null,
    })));
  });

  it("permite editar días, monto USD y cancelar en el diálogo", async () => {
    await abrirNuevaTarifa();
    const desdeDia = screen.getByLabelText("Desde día");
    const hastaDia = screen.getByLabelText(/Hasta día/);
    const monto = screen.getByLabelText(/Monto por día \(USD\)/);

    fireEvent.change(desdeDia, { target: { value: "5" } });
    expect(desdeDia).toHaveValue(5);
    fireEvent.change(hastaDia, { target: { value: "10" } });
    expect(hastaDia).toHaveValue(10);
    fireEvent.change(hastaDia, { target: { value: "" } });
    expect(hastaDia).toHaveValue(null);
    fireEvent.change(monto, { target: { value: "125" } });
    expect(monto).toHaveValue("125");

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.getByRole("alertdialog", { name: "¿Descartar los cambios?" })).toBeInTheDocument();
  });

  it("renderiza la tarjeta móvil y abre la confirmación al eliminar", () => {
    state.mobile = true;
    state.tarifas = [{
      id: "dv-1",
      tipo_contenedor_id: "20",
      desde_dia: 6,
      hasta_dia: null,
      monto_por_dia_usd: 150,
      vigente_desde: "2026-01-01",
      vigente_hasta: null,
      notas: null,
    }];
    render(<MemoryRouter><CosteoDemorasVenta /></MemoryRouter>);

    expect(screen.getByText("20DV")).toBeInTheDocument();
    expect(screen.getByText(/Días 6–∞/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Eliminar tarifa de demoras" }));
    expect(screen.getByRole("alertdialog", { name: "¿Eliminar tarifa de demoras?" })).toBeInTheDocument();
  });
});
