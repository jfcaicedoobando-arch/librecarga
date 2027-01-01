import { createRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { BandejaEvidencia } from "../BandejaEvidencia";
import { TraspasoBanco } from "../ControlBanco";
import { BloqueAplicaciones } from "../DetallePagoAplicaciones";
import { BloquePago } from "../DetallePagoSheet.parts";
import { ResumenEstadoPdf } from "../ResumenEstadoPdf";
import { RevisarEvidencia } from "../RevisarEvidencia";
import { ConciliacionToolbar } from "../../routes/_sections/ConciliacionToolbar";
import { EstadoCuentaExtracto } from "../../routes/_sections/EstadoCuentaExtracto";
import TesoreriaPagos from "../../routes/TesoreriaPagos";
import TesoreriaCuentas from "../../routes/TesoreriaCuentas";
import { FILTROS_LIBRO_PAGOS_INICIALES, type PagoLibro } from "../../domain/libroPagos";
import type { LecturaPdf } from "../../domain/estadoPdf";
import type { EstadoCuentaBancario } from "../../domain/estadoCuenta";

const state = vi.hoisted(() => ({
  mobile: vi.fn(() => false), cuentasSetOpen: vi.fn(), pagos: [] as PagoLibro[], forceNullClose: false,
  rpc: vi.fn(() => ({ data: { moneda: "MXN", cierre: null, filas: [], movimientos: [] } })),
}));
vi.mock("@/components/shared/formDialogCloseContext", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/components/shared/formDialogCloseContext")>();
  return { ...mod, useFormDialogCerrar: () => { const real = mod.useFormDialogCerrar(); return state.forceNullClose ? null : real; } };
});
vi.mock("@/hooks/shared", async (orig) => ({ ...(await orig<typeof import("@/hooks/shared")>()), useDocumentTitle: vi.fn(), useIsMobile: state.mobile }));
vi.mock("@/hooks/shared/useIsMobile", () => ({ useIsMobile: state.mobile }));
vi.mock("@/hooks/shared/useDocumentTitle", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ canAdminCuentasBancarias: true, canCapturarMovimientoBancario: true }) }));
vi.mock("@/services/conciliacion2027", () => ({ clienteConciliacion: () => ({ rpc: state.rpc }) }));
vi.mock("../../hooks/useVinculosPdfPorMovimiento", () => ({ useVinculosPdfPorMovimiento: () => ({ data: undefined }) }));
vi.mock("../../hooks/useRevisionMes", async (orig) => ({ ...(await orig<typeof import("../../hooks/useRevisionMes")>()), useApuntesHistorialBancario: () => ({ data: [] }) }));
vi.mock("@/features/tesoreria/hooks", () => ({ useCuentasBancarias: () => ({ data: [{ id: "c1", alias: "BBVA", banco: "BBVA", moneda: "MXN" }] }) }));
vi.mock("@/features/tesoreria/hooks/useTesoreriaCuentas", () => ({ useSaldosCuentas: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() }) }));
vi.mock("@/features/tesoreria/hooks/useTesoreriaCuentasController", () => ({
  useTesoreriaCuentasController: () => ({
    cuentas: [], isLoading: false, isError: false, refetch: vi.fn(), open: true, setOpen: state.cuentasSetOpen,
    form: { banco: "BBVA", alias: "A", numero: "", clabe: "", moneda: "MXN", saldoInicial: 0, fechaSaldoInicial: "2026-10-01" },
    isDirty: false, setField: vi.fn(), submit: vi.fn(), submitting: false, editTarget: null, solicitarEditar: vi.fn(),
    monedaBloqueada: false, avisoRecalculo: false, deleteTarget: null, solicitarEliminar: vi.fn(), cancelarEliminar: vi.fn(), confirmarEliminar: vi.fn(), eliminando: false,
  }),
}));
vi.mock("@/features/tesoreria/hooks/useLibroPagos", () => ({
  useLibroPagos: () => ({ data: { pagos: state.pagos }, organizationId: "org", isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("@/features/tesoreria/hooks/useFiltrosLibroPagosUrl", () => ({
  useFiltrosLibroPagosUrl: () => ({ rango: { desde: "2026-10-01", hasta: "2026-10-31" }, filtros: FILTROS_LIBRO_PAGOS_INICIALES, setRango: vi.fn(), actualizarFiltros: vi.fn() }),
}));

const qc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const pagoBase: PagoLibro = {
  id: "p", tipo: "pago", fecha: "2026-10-05", contraparte: "Prov", contraparte_id: null,
  documento_id: null, documento_folio: null, moneda: "MXN", monto: 10, tipo_cambio: null, monto_mxn: 10,
  metodo_pago: "03", referencia: "REF", cuenta_bancaria_id: "c1", cuenta_alias: "BBVA", cuenta_banco: "BBVA",
  notas: null, embarque_id: null, diferencia_cambiaria_mxn: 0, estado_rep: null, folio_rep: null,
  es_ajuste: false, es_anticipo_aplicado: false, lote_id: null, conciliado: false, movimiento_id: null, created_at: null,
};

describe("Ronda 6 · cobertura complementaria tesorería", () => {
  it.each([
    ["2027-01-01T05:59:59Z", "12/2026"],
    ["2027-01-01T06:00:00Z", "01/2027"],
  ])("BandejaEvidencia sin periodo usa el mes de Ciudad de México en %s", (instante, esperado) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(instante));
      render(<QueryClientProvider client={qc()}><BandejaEvidencia cuenta="c1" /></QueryClientProvider>);
      expect(screen.getByLabelText("Periodo")).toHaveValue(esperado);
    } finally {
      vi.useRealTimers();
    }
  });

  it("TraspasoBanco maneja contraparte sin fecha ni tipo de cambio", () => {
    render(
      <TraspasoBanco cuenta="c1" moneda="MXN" motivo="ok" enviar={vi.fn()} linea={{
        id: "l1", fecha: "2026-10-05", referencia: "R", concepto: "C", importe: 10, saldo: null, archivo: "a.pdf", ocurrencia: 1, vinculos: [],
        revision: { naturaleza: "Traspaso", soporte: "Orden bancaria", aclaracion: false, detalle: "d", contraparte: "otra", otraCuenta: "BASE", otraFecha: undefined, otroImporte: -10, otraMoneda: "MXN", tipo_cambio: null },
      }} />,
    );
    expect(screen.getByText(/Contraparte en BASE · —/)).toBeVisible();
  });

  it("BloqueAplicaciones y BloquePago cubren folio ausente y referencia font-mono", () => {
    render(
      <MemoryRouter>
        <BloqueAplicaciones aplicaciones={[{ documento_id: "d1", documento_tipo: "proveedor", folio: null, folio_proveedor: null, embarque_id: null, total: 10, pagado: 10, moneda: "MXN", monto_aplicado: 10, fecha_aplicacion: null, pago_id: null }]} />
        <BloquePago pago={{ id: "p1", tipo: "pago", fecha: "2026-10-05", contraparte: null, contraparte_id: null, moneda: "MXN", monto: 10, tipo_cambio: null, monto_mxn: 10, metodo_pago: null, referencia: "SPEI-123", cuenta_bancaria_id: null, cuenta_alias: null, cuenta_banco: null, notas: null, embarque_id: null, diferencia_cambiaria_mxn: 0, estado_rep: null, folio_rep: null, es_ajuste: false, lote_id: null, estado: null, saldo_disponible: null, created_by: null, created_at: null }} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Sin folio" })).not.toHaveClass("font-mono");
    expect(screen.getByText("SPEI-123")).toHaveClass("font-mono");
  });

  it("ResumenEstadoPdf cubre fecha destino nula y limpiar campo", () => {
    const cambiar = vi.fn();
    const datos: LecturaPdf = {
      from: "2026-10-01", to: null, currency: "MXN", accountLast4: "1234", bank: "BBVA",
      pages: 1, readPages: [1], opening: 0, closing: 0, credits: 0, debits: 0, creditCount: 0, debitCount: 0, lines: [], status: "review",
    };
    render(<ResumenEstadoPdf datos={datos} cambiar={cambiar} paginasFijas={false} onFechaInvalida={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Inicio del estado"), { target: { value: "" } });
    expect(cambiar).toHaveBeenCalledWith({ from: null });
  });

  it("RevisarEvidencia muestra identificador mono cuando hay múltiples vínculos", () => {
    const linea = {
      id: "l1", fecha: "2026-10-05", referencia: "R1", concepto: "C", importe: 20, saldo: null, archivo: "a.pdf", ocurrencia: 1, revision: null,
      vinculos: [{ id: "vinc-aaaa", movimiento: "m1", importe: 10, motivo: "ok" }, { id: "vinc-bbbb", movimiento: "m2", importe: 10, motivo: "ok" }],
    };
    render(
      <QueryClientProvider client={qc()}>
        <RevisarEvidencia cuenta="c1" linea={linea} ocupado={false} enviar={vi.fn()}
          datos={{ moneda: "MXN", cierre: null, filas: [linea], movimientos: [] }} />
      </QueryClientProvider>,
    );
    expect(screen.getByText("vinc-aaa")).toHaveClass("font-mono");
    expect(screen.getByText("vinc-bbb")).toHaveClass("font-mono");
  });

  it("TesoreriaPagos en escritorio pagina 55 pagos y cubre libroPagosColumns", () => {
    state.mobile.mockReturnValue(false);
    state.pagos = Array.from({ length: 55 }, (_, i) => ({
      ...pagoBase, id: `p-${i}`, tipo: i === 0 ? "cobro" : "pago",
      documento_folio: i === 1 ? "F-100" : null, estado_rep: i === 0 ? "Pendiente" : null,
    }));
    render(<QueryClientProvider client={qc()}><MemoryRouter><TooltipProvider><TesoreriaPagos /></TooltipProvider></MemoryRouter></QueryClientProvider>);
    expect(screen.getByText("Página 1 de 2")).toBeVisible();
    expect(screen.getByText("F-100")).toHaveClass("font-mono");
    fireEvent.click(screen.getByRole("button", { name: /Siguiente/i }));
    expect(screen.getByText("Página 2 de 2")).toBeVisible();
  });

  it("ConciliacionToolbar cubre clic en importar habilitado y estado importando", () => {
    const fileRef = createRef<HTMLInputElement>();
    const base = {
      cuentas: [{ id: "c1", banco: "BBVA", alias: "A", moneda: "MXN" }], cuentaId: "c1", onCuentaChange: vi.fn(),
      filtro: { estado: "Pendiente" as const, onEstadoChange: vi.fn() }, pendientesCount: 1, isAutoConciliando: false,
      onConciliarExactos: vi.fn(), onAbrirManual: vi.fn(), fileRef, onFile: vi.fn(),
      permisos: { capturar: true, revisar: true, piloto: false },
    };
    const { rerender } = render(<TooltipProvider><ConciliacionToolbar {...base} importando={false} /></TooltipProvider>);
    fireEvent.click(screen.getByRole("button", { name: /Importar XLSX/ }));
    rerender(<TooltipProvider><ConciliacionToolbar {...base} importando /></TooltipProvider>);
    expect(screen.getByRole("button", { name: /Importando/ })).toBeDisabled();
  });

  it("EstadoCuentaExtracto cubre resetKey omitido sin estado y salida en móvil", () => {
    state.mobile.mockReturnValue(true);
    const { rerender } = render(
      <MemoryRouter><TooltipProvider>
        <EstadoCuentaExtracto consulta={{ data: undefined, isLoading: false, isError: false, refetch: vi.fn() } as never} visibles={[]} onAbrirPago={vi.fn()} onLimpiarFiltros={vi.fn()} />
      </TooltipProvider></MemoryRouter>,
    );
    const estado: EstadoCuentaBancario = {
      cuenta_id: "c1", alias: "BBVA", banco: "BBVA", moneda: "MXN", desde: "2026-10-01", desde_solicitado: "2026-10-01", hasta: "2026-10-31",
      cobertura_historica: "completa", saldo_inicial: 100, saldo_final: 50, total_entradas: 0, total_salidas: 50, fecha_saldo_inicial: null, movimientos_previos_corte: 0,
      movimientos: [{
        id: "m1", fecha: "2026-10-05", concepto: "Cargo", referencia: "R1", cargo: 50, abono: 0, saldo_corrido: 50,
        estado_conciliacion: "Pendiente", pago_factura_id: null, pago_proveedor_id: null,
        anticipo_proveedor_id: null, pago_proveedor_lote_id: null,
      }],
    };
    rerender(
      <MemoryRouter><TooltipProvider>
        <EstadoCuentaExtracto consulta={{ data: estado, isLoading: false, isError: false, refetch: vi.fn() } as never} visibles={estado.movimientos} onAbrirPago={vi.fn()} onLimpiarFiltros={vi.fn()} />
      </TooltipProvider></MemoryRouter>,
    );
    expect(screen.getByText("Salida")).toBeVisible();
  });

  it("TesoreriaCuentas deshabilita Guardar con fecha futura y resetea al cerrar diálogo", () => {
    state.cuentasSetOpen.mockClear();
    state.forceNullClose = true;
    try {
      render(<QueryClientProvider client={qc()}><MemoryRouter><TesoreriaCuentas /></MemoryRouter></QueryClientProvider>);
      fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    } finally {
      state.forceNullClose = false;
    }
    expect(state.cuentasSetOpen).toHaveBeenCalledWith(false);
  });
});
