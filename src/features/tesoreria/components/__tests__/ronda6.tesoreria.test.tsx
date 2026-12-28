import { createRef } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { EditorEstadoPdf } from "../EditorEstadoPdf";
import { MovimientosEstadoPdf } from "../MovimientosEstadoPdf";
import { TablaEvidencia } from "../TablaEvidencia";
import { DistribuirEvidencia } from "../DistribuirEvidencia";
import { DetallePagoSheet } from "../DetallePagoSheet";
import { EstadoCuentaExtracto } from "../../routes/_sections/EstadoCuentaExtracto";
import { EstadoCuentaExportButtons } from "../../routes/_sections/EstadoCuentaExportButtons";
import { LibroPagosExportButtons } from "../../routes/_sections/LibroPagosExportButtons";
import { ConciliacionToolbar } from "../../routes/_sections/ConciliacionToolbar";
import { NuevaCuentaFormFields } from "../../routes/_sections/NuevaCuentaFormFields";
import type { EstadoPdf } from "../../services/estadoPdf";
import type { MovimientoEstadoCuenta, EstadoCuentaBancario } from "../../domain/estadoCuenta";

const mock = vi.hoisted(() => ({
  mobile: vi.fn(() => false),
  vinculos: vi.fn((_ids: string[]) => ({ data: undefined })),
  pagoDetalle: vi.fn(),
}));
vi.mock("@/hooks/shared/useIsMobile", () => ({ useIsMobile: mock.mobile }));
vi.mock("../../services/cotejoOriginal", () => ({ cotejarOriginal: vi.fn(() => Promise.resolve("no-comparable")) }));
vi.mock("../../hooks/useVinculosPdfPorMovimiento", () => ({ useVinculosPdfPorMovimiento: mock.vinculos }));
vi.mock("../../hooks/usePagoDetalle", () => ({ usePagoDetalle: mock.pagoDetalle }));

const cuentaPdf = { id: "c1", organization_id: "o1", banco: "BBVA", numero_cuenta: "00001234", moneda: "MXN" };
const baseEstadoPdf: EstadoPdf = {
  id: "e1", status: "review", version: 1, deliveredVersion: 0, support: "sha256:" + "a".repeat(64),
  from: "2026-10-01", to: "2026-10-31", currency: "MXN",
  lectura: {
    from: "2026-10-01", to: "2026-10-31", currency: "MXN", accountLast4: "1234", bank: "BBVA",
    pages: 1, readPages: [1], opening: 100, closing: 90, debits: 10, debitCount: 1, credits: 0, creditCount: 0,
    lines: [{ id: "l1", page: 1, date: "2026-10-05", amount: -10, reference: "REF-1", description: "Cargo" }],
    status: "review",
  },
};

function makeMov(i: number): MovimientoEstadoCuenta {
  return {
    id: `m-${i}`, fecha: "2026-10-05", concepto: `Mov ${i}`, referencia: `R-${i}`,
    cargo: 0, abono: 10, saldo_corrido: 10 * (i + 1), estado_conciliacion: "Pendiente",
    pago_factura_id: null, pago_proveedor_id: null, anticipo_proveedor_id: null, pago_proveedor_lote_id: null,
  };
}

describe("Ronda 6 · tesorería", () => {
  it("EditorEstadoPdf solicita confirmación al cerrar sin guardar cuando hay cambios", async () => {
    const cerrar = vi.fn();
    render(<EditorEstadoPdf cuenta={cuentaPdf} estado={baseEstadoPdf} ocupado={false} obsoleto={false} cerrar={cerrar} guardar={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Descripción"), { target: { value: "Cargo editado" } });
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sin guardar" }));
    expect(screen.getByRole("alertdialog")).toBeVisible();
    expect(cerrar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Seguir editando" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sin guardar" }));
    fireEvent.click(screen.getByRole("button", { name: "Descartar cambios" }));
    expect(cerrar).toHaveBeenCalledOnce();
  });

  it("MovimientosEstadoPdf borra directo filas vacías y confirma filas con datos", () => {
    const cambiar = vi.fn();
    const { rerender } = render(
      <MovimientosEstadoPdf lineas={[{ id: "vacia", page: 1, date: "", reference: "", description: "", amount: 0 }]} cambiar={cambiar} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Quitar fila 1" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(cambiar).toHaveBeenCalledWith([]);

    cambiar.mockClear();
    rerender(<MovimientosEstadoPdf lineas={baseEstadoPdf.lectura!.lines} cambiar={cambiar} desde="2026-10-01" hasta="2026-10-31" />);
    fireEvent.click(screen.getByRole("button", { name: "Quitar fila 1" }));
    expect(screen.getByRole("alertdialog")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Conservar" }));
    expect(cambiar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Quitar fila 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Quitar movimiento" }));
    expect(cambiar).toHaveBeenCalledWith([]);
  });

  it("EstadoCuentaExtracto pagina de 50 en 50, pide vínculos sólo del slice y reinicia al cambiar resetKey", () => {
    mock.mobile.mockReturnValue(false);
    mock.vinculos.mockClear();
    const movs = Array.from({ length: 55 }, (_, i) => makeMov(i));
    const estado: EstadoCuentaBancario = {
      cuenta_id: "c1", alias: "BBVA", banco: "BBVA", moneda: "MXN", desde: "2026-10-01", desde_solicitado: "2026-10-01", hasta: "2026-10-31",
      cobertura_historica: "completa", saldo_inicial: 0, saldo_final: 550, total_entradas: 550, total_salidas: 0,
      fecha_saldo_inicial: null, movimientos_previos_corte: 0, movimientos: movs,
    };
    const consulta = { data: estado, isLoading: false, isError: false, refetch: vi.fn() } as never;
    const { rerender } = render(
      <MemoryRouter><TooltipProvider>
        <EstadoCuentaExtracto consulta={consulta} visibles={movs} onAbrirPago={vi.fn()} onLimpiarFiltros={vi.fn()} resetKey="k1" />
      </TooltipProvider></MemoryRouter>,
    );
    expect(mock.vinculos.mock.lastCall?.[0]).toHaveLength(50);
    expect(mock.vinculos.mock.lastCall?.[0][0]).toBe("m-0");
    fireEvent.click(screen.getByRole("button", { name: /Siguiente/i }));
    expect(mock.vinculos.mock.lastCall?.[0]).toHaveLength(5);
    expect(mock.vinculos.mock.lastCall?.[0][0]).toBe("m-50");
    rerender(
      <MemoryRouter><TooltipProvider>
        <EstadoCuentaExtracto consulta={consulta} visibles={movs} onAbrirPago={vi.fn()} onLimpiarFiltros={vi.fn()} resetKey="k2" />
      </TooltipProvider></MemoryRouter>,
    );
    expect(mock.vinculos.mock.lastCall?.[0]).toHaveLength(50);
    expect(mock.vinculos.mock.lastCall?.[0][0]).toBe("m-0");
  });

  it("TablaEvidencia pagina de 50 en 50 en móvil y escritorio y reinicia con resetKey", () => {
    const filas = Array.from({ length: 55 }, (_, i) => ({
      linea: {
        id: `ev-${i}`, fecha: "2026-10-05", referencia: `REF-${i}`, concepto: `Linea ${i}`, importe: 10,
        saldo: null, archivo: "a.csv", ocurrencia: 1, versionLinea: "1", revision: null, vinculos: [],
      },
      estado: "Pendiente" as const, pendiente: 1000, exacto: null,
    }));
    mock.mobile.mockReturnValue(true);
    const { rerender } = render(
      <TablaEvidencia filas={filas} moneda="MXN" marcados={[]} marcar={vi.fn()} setSeleccion={vi.fn()} detalleId="d" resetKey="a" />,
    );
    expect(within(screen.getByRole("list", { name: "Líneas del estado bancario" })).getAllByRole("listitem")).toHaveLength(50);
    fireEvent.click(screen.getByRole("button", { name: /Siguiente/i }));
    expect(within(screen.getByRole("list", { name: "Líneas del estado bancario" })).getAllByRole("listitem")).toHaveLength(5);
    mock.mobile.mockReturnValue(false);
    rerender(
      <TablaEvidencia filas={filas} moneda="MXN" marcados={[]} marcar={vi.fn()} setSeleccion={vi.fn()} detalleId="d" resetKey="b" />,
    );
    expect(screen.getByText("Página 1 de 2")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /Siguiente/i }));
    expect(screen.getByText("Página 2 de 2")).toBeVisible();
  });

  it("DistribuirEvidencia formatea fecha es-MX y aplica font-mono en referencia", () => {
    const linea = {
      id: "l1", fecha: "2026-10-05", referencia: "SPEI-9", concepto: "Abono", importe: 100,
      saldo: null, archivo: "a.pdf", ocurrencia: 1, versionLinea: "1", revision: null, vinculos: [],
    };
    const datos = {
      moneda: "MXN", corte: "2026-10-01", cierre: null, filas: [linea],
      movimientos: [{ id: "m1", fecha: "2026-10-05", concepto: "Depósito", referencia: "SPEI-9", importe: 100, aplicado: 0, version: "1", versionSaldo: "1", repeticiones: 1 }],
    };
    render(<DistribuirEvidencia linea={linea} datos={datos} enviar={vi.fn()} detalle="ok" aclaracion={false} irANota={vi.fn()} />);
    expect(screen.getAllByText(/05\/10\/2026/)).toHaveLength(2);
    expect(screen.getByText("SPEI-9")).toHaveClass("font-mono");
  });

  it("DetallePagoSheet muestra Alert con reintento y overscroll-contain cuando falla la consulta", () => {
    const refetch = vi.fn();
    mock.pagoDetalle.mockReturnValue({ data: undefined, isLoading: false, isError: true, error: new Error("fallo red"), refetch });
    render(<MemoryRouter><DetallePagoSheet ref_pago={{ tipo: "pago", id: "p1" }} onOpenChange={vi.fn()} /></MemoryRouter>);
    expect(screen.getByRole("dialog")).toHaveClass("overscroll-contain");
    expect(screen.getByRole("alert")).toHaveTextContent("fallo red");
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it("ConciliacionToolbar, EstadoCuentaExportButtons y LibroPagosExportButtons hacen focusable Hint al deshabilitar", () => {
    const estado: EstadoCuentaBancario = {
      cuenta_id: "c1", alias: "BBVA", banco: "BBVA", moneda: "MXN", desde: "2026-10-01", desde_solicitado: "2026-10-01", hasta: "2026-10-31",
      cobertura_historica: "completa", saldo_inicial: 0, saldo_final: 0, total_entradas: 0, total_salidas: 0,
      fecha_saldo_inicial: null, movimientos_previos_corte: 0, movimientos: [],
    };
    render(
      <TooltipProvider>
        <ConciliacionToolbar
          cuentas={[]} cuentaId="" onCuentaChange={vi.fn()} filtro={{ estado: "Pendiente", onEstadoChange: vi.fn() }}
          pendientesCount={0} isAutoConciliando={false} onConciliarExactos={vi.fn()} onAbrirManual={vi.fn()}
          fileRef={createRef<HTMLInputElement>()} onFile={vi.fn()} importando={false}
          permisos={{ capturar: true, revisar: true, piloto: false }}
        />
        <EstadoCuentaExportButtons estado={estado} movimientos={[]} filtros={{ texto: "", tipo: "todos" }} />
        <LibroPagosExportButtons
          pagos={[]} rango={{ desde: "2026-10-01", hasta: "2026-10-31" }}
          totales={{ cobradoMxn: 0, pagadoMxn: 0, devueltoMxn: 0, netoMxn: 0, conteo: 0, sinTcCount: 0 }}
          organizationId="org" filtros={{ vista: "todos", texto: "", cuentaId: "", moneda: "", metodo: "", conciliacion: "todos", rep: "todos" }}
          totalPeriodo={0}
        />
      </TooltipProvider>,
    );
    expect(screen.getByRole("button", { name: /Movimiento manual/ }).closest("span")).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("button", { name: /Importar XLSX/ }).closest("span")).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("button", { name: /Conciliar coincidencias/ }).closest("span")).toHaveAttribute("tabindex", "0");
    expect(screen.getAllByRole("button", { name: "CSV" })[0].closest("span")).toHaveAttribute("tabindex", "0");
    expect(screen.getAllByRole("button", { name: "Exportar PDF" })[1].closest("span")).toHaveAttribute("tabindex", "0");
  });

  it("NuevaCuentaFormFields reporta fecha futura vía onFechaInvalida", () => {
    const onFechaInvalida = vi.fn();
    render(<NuevaCuentaFormFields form={{ banco: "BBVA", alias: "Test", numero: "", clabe: "", moneda: "MXN", saldoInicial: 0, fechaSaldoInicial: "2099-01-01" }} setField={vi.fn()} onFechaInvalida={onFechaInvalida} />);
    expect(onFechaInvalida).toHaveBeenCalledWith(true);
  });
});
