import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { CosteoTarifasTable } from "../CosteoTarifasTable";
import type { TarifaRow } from "../_sections/tarifasColumns";

const mocks = vi.hoisted(() => ({
  mobile: false,
  aprobar: vi.fn(),
  rechazar: vi.fn(),
  reactivar: vi.fn(),
}));

vi.mock("@/hooks/shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/shared")>()),
  useIsMobile: () => mocks.mobile,
}));

vi.mock("../../hooks/useAprobacionTarifa", () => ({
  useAprobacionTarifa: () => ({
    aprobar: { mutate: mocks.aprobar, isPending: false },
    rechazar: { mutate: mocks.rechazar, isPending: false },
    reactivar: { mutate: mocks.reactivar, isPending: false },
  }),
}));

const baseRow: TarifaRow = {
  id: "t-1",
  ruta_id: "r-1",
  tipo_contenedor_id: "c-1",
  puerto_origen_nombre: "Shanghai",
  puerto_origen_code: "CNSHA",
  puerto_origen_country: "CN",
  puerto_destino_nombre: "Manzanillo",
  puerto_destino_code: "MXZLO",
  puerto_destino_country: "MX",
  agente_nombre: "Agente Alfa",
  naviera_nombre: "MSC",
  tipo_contenedor_nombre: "40HC",
  flete_base: 1500,
  recargos_total: 200,
  total_comparable: 1700,
  vigente_desde: "2026-01-01",
  vigente_hasta: "2099-12-31",
  estado: "vigente",
  estado_aprobacion: "borrador",
};

const rechazadaRow: TarifaRow = {
  ...baseRow,
  id: "t-2",
  agente_nombre: "Agente Beta",
  estado_aprobacion: "rechazada",
  motivo_rechazo: "Precio alto",
};

describe("CosteoTarifasTable", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.mobile = false;
  });

  it("ejecuta aprobar, rechazar y reactivar desde la tabla de escritorio", async () => {
    const onEditar = vi.fn();
    const onDuplicar = vi.fn();
    const onEliminar = vi.fn();
    render(
      <MemoryRouter>
        <CosteoTarifasTable
          tarifas={[baseRow, rechazadaRow]}
          isLoading={false}
          onEditar={onEditar}
          onDuplicar={onDuplicar}
          onEliminar={onEliminar}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Aprobar tarifa" }));
    expect(mocks.aprobar).toHaveBeenCalledWith({ id: "t-1" });

    const menus = screen.getAllByRole("button", { name: "Acciones de tarifa" });
    fireEvent.keyDown(menus[1], { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Reactivar como borrador" }));
    expect(mocks.reactivar).toHaveBeenCalledWith("t-2");

    fireEvent.click(screen.getByRole("button", { name: "Rechazar tarifa" }));
    expect(await screen.findByRole("dialog", { name: "Rechazar tarifa" })).toBeInTheDocument();
  });

  it("renderiza la tarjeta móvil con ruta, agente, naviera y vigencia", () => {
    mocks.mobile = true;
    render(
      <MemoryRouter>
        <CosteoTarifasTable
          tarifas={[baseRow]}
          isLoading={false}
          onEditar={vi.fn()}
          onDuplicar={vi.fn()}
          onEliminar={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByText(/Agente Alfa/)).toBeInTheDocument();
    expect(screen.getByText(/MSC/)).toBeInTheDocument();
    expect(screen.getByText("40HC")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aprobar tarifa" })).toBeInTheDocument();
  });
});
