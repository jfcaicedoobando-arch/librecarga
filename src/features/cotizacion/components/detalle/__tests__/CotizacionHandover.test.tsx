import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CotizacionRow } from "@/features/cotizacion/types";
const mocks = vi.hoisted(() => ({
  proveedores: { data: null as null | { agente: string; naviera: string }, isError: false, refetch: vi.fn() },
  visible: true,
  role: "vendedor",
  guardar: vi.fn(), selector: vi.fn(),
  query: { isLoading: false, isError: false, data: null as null | { created_at: string; coordinador_id?: string }, refetch: vi.fn() },
}));
vi.mock("@/features/cotizacion/hooks/useCotizacionHandover", () => ({ useCotizacionHandover: () => mocks }));
vi.mock("@/features/catalogos/hooks", () => ({ useTiposContenedor: () => ({ data: [] }) }));
vi.mock("@/features/cotizacion/hooks/useHandoverProveedores", () => ({ useHandoverProveedores: () => mocks.proveedores }));
vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveRole: mocks.role }) }));
vi.mock("@/features/operaciones", () => ({ CoordinadorSelect: (props: unknown) => { mocks.selector(props); return <div data-testid="coord-select" />; } }));
vi.mock("@/features/operaciones/services", () => ({ reasignarCoordinadorHandover: mocks.guardar }));
import { CotizacionHandover } from "../CotizacionHandover";
const cotizacion = {
  id: "c1", cliente_nombre: "Cliente QA", modo: "Marítimo", incoterm: "FOB",
  origen: "Origen QA", destino: "Destino QA", descripcion_mercancia: "Carga QA",
  num_contenedores: 2, peso_kg: 100, volumen_m3: 5, seguro: true,
} as CotizacionRow;
beforeEach(() => {
  mocks.proveedores.data = null;
  mocks.proveedores.isError = false;
  mocks.proveedores.refetch.mockReset();
  mocks.visible = true;
  mocks.role = "vendedor";
  mocks.guardar.mockReset(); mocks.selector.mockClear();
  mocks.query.isLoading = false;
  mocks.query.isError = false;
  mocks.query.data = null;
  mocks.query.refetch.mockReset();
});
describe("CotizacionHandover", () => {
  it("reenvía la asignación revisada con la misma llave tras una respuesta perdida", async () => {
    mocks.query.data = { created_at: "2026-11-06T12:00:00Z", coordinador_id: "actual" };
    mocks.guardar.mockRejectedValueOnce(new Error("Sin respuesta")).mockResolvedValue(undefined);
    render(<CotizacionHandover cotizacion={cotizacion} />);
    const guardar = mocks.selector.mock.lastCall?.[0].onGuardar;
    await expect(guardar("nuevo")).rejects.toThrow("Sin respuesta");
    await guardar("nuevo");
    const first = mocks.guardar.mock.calls[0];
    expect(first).toEqual(["c1", "nuevo", "actual", expect.any(String)]);
    expect(mocks.guardar.mock.calls[1]).toEqual(first);
    await guardar("otro");
    expect(mocks.guardar.mock.calls[2][3]).not.toEqual(first[3]);
  });

  it("no muestra datos sin acceso aunque queden datos en caché", () => {
    mocks.visible = false;
    mocks.query.data = { created_at: "2026-11-06T12:00:00Z" };
    const { container } = render(<CotizacionHandover cotizacion={cotizacion} />);
    expect(container).toBeEmptyDOMElement();
  });
  it("no inventa una ficha cuando no existe", () => {
    const { container } = render(<CotizacionHandover cotizacion={cotizacion} />);
    expect(container).toBeEmptyDOMElement();
  });
  it("muestra carga sin datos operativos", () => {
    mocks.query.isLoading = true;
    const { container } = render(<CotizacionHandover cotizacion={cotizacion} />);
    expect(container.firstChild).not.toBeNull();
    expect(screen.queryByText("Cliente QA")).not.toBeInTheDocument();
  });
  it("permite reintentar el error de lectura", () => {
    mocks.query.isError = true;
    render(<CotizacionHandover cotizacion={cotizacion} />);
    expect(screen.getByRole("alert")).toHaveTextContent("No pudimos cargar el handover");
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(mocks.query.refetch).toHaveBeenCalledOnce();
  });
  it("muestra agente y naviera cuando se resuelven", () => {
    mocks.query.data = { created_at: "2026-11-06T12:00:00Z" };
    mocks.proveedores.data = { agente: "Agente QA", naviera: "Naviera QA" };
    render(<CotizacionHandover cotizacion={cotizacion} />);
    expect(screen.getByText("Agente QA")).toBeInTheDocument();
    expect(screen.getByText("Naviera QA")).toBeInTheDocument();
  });
  it("expone error de proveedores y permite reintentar", () => {
    mocks.query.data = { created_at: "2026-11-06T12:00:00Z" };
    mocks.proveedores.isError = true;
    render(<CotizacionHandover cotizacion={cotizacion} />);
    expect(screen.getByRole("alert")).toHaveTextContent("No pudimos cargar el agente y la naviera");
    fireEvent.click(screen.getByRole("button", { name: "Reintentar proveedores" }));
    expect(mocks.proveedores.refetch).toHaveBeenCalledOnce();
  });
  it("muestra los datos de cotización sólo para un handover existente y sin acciones de escritura", () => {
    mocks.query.data = { created_at: "2026-11-06T12:00:00Z" };
    render(<CotizacionHandover cotizacion={cotizacion} />);
    expect(screen.getByRole("region", { name: "Ficha de handover" })).toBeInTheDocument();
    for (const value of ["Cliente QA", "Origen QA", "Destino QA", "Carga QA", "Marítimo / FOB", "100 kg", "5 m³", "Sí"])
      expect(screen.getByText(value)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("adapta la ficha de carga a FCL, LCL y terrestre", () => {
    mocks.query.data = { created_at: "2026-11-06T12:00:00Z" };
    const { rerender } = render(<CotizacionHandover cotizacion={{ ...cotizacion, tipo_embarque: "FCL" }} />);
    expect(screen.getByText("Número de contenedores").nextElementSibling).toHaveTextContent("2");

    rerender(<CotizacionHandover cotizacion={{ ...cotizacion, tipo_embarque: "LCL", piezas: 4 }} />);
    expect(screen.getByText("Carga consolidada").nextElementSibling).toHaveTextContent("LCL");
    expect(screen.getByText("Piezas").nextElementSibling).toHaveTextContent("4");
    expect(screen.queryByText("Número de contenedores")).not.toBeInTheDocument();

    rerender(<CotizacionHandover cotizacion={{ ...cotizacion, modo: "Terrestre", tipo_unidad: "Caja seca" }} />);
    expect(screen.getByText("Equipo terrestre").nextElementSibling).toHaveTextContent("Caja seca");
    expect(screen.queryByText("Contenedor")).not.toBeInTheDocument();
  });

  it("CotizacionHandover coloca el selector editable de coordinador fuera del dl", () => {
    mocks.role = "admin";
    mocks.query.data = { created_at: "2026-11-06T12:00:00Z", coordinador_id: "coord-1" };
    render(<CotizacionHandover cotizacion={cotizacion} />);
    const selector = screen.getByTestId("coord-select");
    expect(selector.closest("dl")).toBeNull();
  });
});
