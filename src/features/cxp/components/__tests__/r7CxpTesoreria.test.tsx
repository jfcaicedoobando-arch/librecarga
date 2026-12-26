import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { ReporteConciliacion } from "@/features/cxp/services/conciliacionTesoreria";
import { FILTROS_BITACORA_TESORERIA_INICIALES } from "@/features/cxp/services/bitacoraTesoreriaFiltros";
import { hoyMx } from "@/lib/date/mx";

const state = vi.hoisted(() => ({
  role: "admin" as string | null,
  conciliar: {
    data: null as ReporteConciliacion | null,
    isError: false, isPending: false, error: null as Error | null, mutate: vi.fn(),
  },
  historial: {
    data: [] as unknown[],
    isLoading: false, isFetching: false, isError: false, error: null as Error | null, refetch: vi.fn(),
  },
}));

vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ role: state.role }) }));
vi.mock("@/features/cxp/hooks/useConciliarTesoreria", () => ({ useConciliacionAutomaticaFactura: () => state.conciliar }));
vi.mock("@/features/cxp/hooks/useRegenerarMovimientoPago", () => ({
  useRegenerarMovimientoPago: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/features/cxp/hooks/useHistorialFactura", () => ({ useHistorialFactura: () => state.historial }));
vi.mock("@/components/shared/documento/DocumentoRailCard", () => ({
  DocumentoRailCard: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/features/proveedor/hooks", () => ({ useProveedoresLite: () => ({ data: [] }) }));
vi.mock("@/features/presupuesto/hooks", () => ({ usePresupuestoCategorias: () => ({ data: [] }) }));

import { ConciliacionTesoreriaSection } from "../ConciliacionTesoreriaSection";
import { HistorialFacturaSection } from "../HistorialFacturaSection";
import { BitacoraTesoreriaToolbar } from "../BitacoraTesoreriaToolbar";
import { CxpFiltros } from "../CxpFiltros";
import { DialogPagoLoteDatos } from "../DialogPagoLoteDatos";
import { PagosTable } from "../DialogDetallePagosProveedor.sections";

describe("R7 CxP tesorería, historial y pickers", () => {
  it("ConciliacionTesoreriaSection usa h2 sin permiso y muestra icono neutro cuando reporte es null", () => {
    state.role = "operador";
    const { rerender, container } = render(
      <ConciliacionTesoreriaSection facturaId="f1" monedaFactura="MXN" />,
    );
    expect(screen.getByRole("heading", { level: 2, name: "Comprobación de pagos y saldo" })).toBeVisible();
    state.role = "admin";
    state.conciliar = { data: null, isError: false, isPending: false, error: null, mutate: vi.fn() };
    rerender(<ConciliacionTesoreriaSection facturaId="f1" monedaFactura="MXN" />);
    expect(screen.getByText("Pendiente de comprobación")).toBeVisible();
    expect(container.querySelector(".lucide-clock")).toBeInTheDocument();
    expect(container.querySelector(".lucide-check-circle-2")).not.toBeInTheDocument();
  });

  it("ConciliacionTesoreriaSection muestra ErrorStateInline al fallar y reintenta al pulsar", () => {
    const mutate = vi.fn();
    state.role = "admin";
    state.conciliar = { data: null, isError: true, isPending: false, error: new Error("Fallo RPC"), mutate };
    render(<ConciliacionTesoreriaSection facturaId="f1" monedaFactura="MXN" />);
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudo comprobar los pagos y el saldo");
    expect(screen.getByRole("alert")).toHaveTextContent("Fallo RPC");
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(mutate).toHaveBeenCalledWith({ facturaId: "f1" });
  });

  it("ConciliacionTesoreriaSection renderiza cuadrado, alerta y resumen de saldo con focus-visible", () => {
    const base: ReporteConciliacion = {
      facturasRevisadas: 1, facturasActualizadas: 0,
      facturas: [{
        facturaId: "f1", folio: "FP-1", moneda: "MXN", total: 100, pagado: 100,
        notasCredito: 0, saldo: 0, estado: "Pagada", pagos: 1, movimientos: 1,
      }],
      incidencias: [],
      proveedores: [{ proveedorId: "p1", moneda: "MXN", saldoPendiente: 50, facturasAbiertas: 1 }],
      conciliadoAt: "2026-10-01T12:00:00Z",
    };
    state.role = "admin";
    state.conciliar = { data: base, isError: false, isPending: false, error: null, mutate: vi.fn() };
    const { container, rerender } = render(<ConciliacionTesoreriaSection facturaId="f1" monedaFactura="MXN" />);
    expect(container.querySelector(".lucide-check-circle-2")).toBeInTheDocument();
    expect(screen.getByText("Consultar saldo global del proveedor").className).toContain("focus-visible:ring-2");

    state.conciliar = {
      ...state.conciliar,
      data: {
        ...base,
        incidencias: [{
          pagoId: "pg1", facturaId: "f1", folio: "FP-1", fechaPago: "2026-10-01",
          monto: 100, moneda: "MXN", montoEsperadoMxn: 100, cargoMxn: 0, tipo: "sin_movimiento",
        }],
      },
    };
    rerender(<ConciliacionTesoreriaSection facturaId="f1" monedaFactura="MXN" />);
    expect(container.querySelector(".lucide-alert-triangle")).toBeInTheDocument();
  });

  it("HistorialFacturaSection usa ErrorStateInline con reintento y role=status al refrescar", () => {
    const refetch = vi.fn();
    state.historial = { data: [], isLoading: false, isFetching: false, isError: true, error: new Error("Boom"), refetch };
    const { rerender } = render(<HistorialFacturaSection facturaId="f1" compacto />);
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudo cargar el historial.");
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(refetch).toHaveBeenCalledOnce();
    state.historial = {
      data: [{ ts: "2026-10-04T10:00:00Z", tipo: "creada", descripcion: "Alta", actor_email: "a@b.c", monto: 10, moneda: "MXN", detalles: {} }],
      isLoading: false, isFetching: true, isError: false, error: null, refetch,
    };
    rerender(<HistorialFacturaSection facturaId="f1" compacto />);
    expect(screen.getByRole("status")).toHaveTextContent("Actualizando…");
    expect(screen.getByRole("status").querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("BitacoraTesoreriaToolbar muestra aviso al capturar fecha inválida y lo limpia", () => {
    const onChange = vi.fn();
    render(
      <BitacoraTesoreriaToolbar
        filtros={{ ...FILTROS_BITACORA_TESORERIA_INICIALES, desde: "2026-10-01" }}
        onChange={onChange} usuarios={["ana@test.local"]}
      />,
    );
    const desde = screen.getByRole("textbox", { name: "Fecha del evento desde" });
    fireEvent.change(desde, { target: { value: "31/02/2026" } });
    fireEvent.blur(desde);
    expect(screen.getByRole("status")).toHaveTextContent("Revisa el formato o rango de fechas");
    fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }));
    expect(onChange).toHaveBeenCalled();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("CxpFiltros deshabilita Aplicar cuando una fecha del sheet es inválida y la limpia al limpiar filtros", () => {
    render(
      <CxpFiltros
        search="" onSearchChange={vi.fn()} estatus="todos" onEstatusChange={vi.fn()}
        moneda="todas" onMonedaChange={vi.fn()} origen="todos" onOrigenChange={vi.fn()}
        aprobacion="todos" onAprobacionChange={vi.fn()} proveedorId="todos" onProveedorChange={vi.fn()}
        categoriaPresupuestoId="todas" onCategoriaPresupuestoChange={vi.fn()}
        fechaDesde="2026-10-01" onFechaDesdeChange={vi.fn()}
        fechaHasta="2026-10-05" onFechaHastaChange={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Filtros/ }));
    const desde = screen.getByRole("textbox", { name: /Emisión.*desde/i });
    fireEvent.change(desde, { target: { value: "31/02/2026" } });
    fireEvent.blur(desde);
    expect(screen.getByRole("button", { name: "Aplicar" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Limpiar" }));
    expect(screen.getByRole("button", { name: "Aplicar" })).not.toBeDisabled();
  });

  it("DialogPagoLoteDatos formatea TC DOF con 4 decimales y rechaza fecha futura", () => {
    const onInvalidChange = vi.fn();
    render(
      <DialogPagoLoteDatos
        moneda="USD" proveedorOrigen="Extranjero" fecha={hoyMx()} onFecha={vi.fn()}
        fechaControl={{ onInvalidChange }} total="100" onTotal={vi.fn()} saldoTotal={100}
        tcDof={{ usdMxn: 18.5, fecha: "2026-10-01" }} tcEstado={{ aplicable: 18.5 }}
        metodo="Transferencia" onMetodo={vi.fn()} cuentaId="" onCuentaId={vi.fn()}
        cuentasMoneda={[]} requiereCuenta referencia="" onReferencia={vi.fn()}
      />,
    );
    expect(screen.getByText(/TC DOF USD 18\.5000/)).toBeVisible();
    const fecha = screen.getByRole("textbox", { name: "Fecha del pago" });
    fireEvent.change(fecha, { target: { value: "31/12/2099" } });
    fireEvent.blur(fecha);
    expect(onInvalidChange).toHaveBeenLastCalledWith(true);
  });

  it("PagosTable expone columna Acciones sr-only e iconos aria-hidden en PagoFila", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <TooltipProvider>
            <PagosTable
              pagos={[{
                id: "p1", fecha_pago: "2026-10-01", metodo_pago: "Transferencia",
                monto: 100, moneda: "MXN", cuenta_bancaria_id: null,
              }]}
              isLoading={false} isError={false} retrying={false} onRetry={vi.fn()}
              canEdit onEliminarPago={vi.fn()}
            />
          </TooltipProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByText("Acciones")).toHaveClass("sr-only");
    expect(screen.getByRole("button", { name: "Eliminar pago" }).querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });
});
