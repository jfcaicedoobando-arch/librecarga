import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { estadoConSaldoPortal } from "../../../domain/portalFacturaSaldo";
import PortalFacturaPagosCard from "../PortalFacturaPagosCard";

const { pagos, notas, saldo } = vi.hoisted(() => ({ pagos: vi.fn(), notas: vi.fn(), saldo: vi.fn() }));
vi.mock("@/features/portal/hooks", () => ({
  usePortalPagosFactura: pagos,
  usePortalNotasCreditoFactura: notas,
  usePortalResumenSaldoFactura: saldo,
}));

const props = { facturaId: "factura-qa", totalFactura: 123, moneda: "MXN" };
const consulta = { isLoading: false, isError: false, isFetching: false };
const reintentarPagos = vi.fn();
const reintentarNotas = vi.fn();
const reintentarSaldo = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  pagos.mockReturnValue({ ...consulta, data: [], refetch: reintentarPagos });
  notas.mockReturnValue({ ...consulta, data: [], refetch: reintentarNotas });
  saldo.mockReturnValue({ ...consulta, data: { saldo: 0, pagado: 123, notasCredito: 0 }, refetch: reintentarSaldo });
});

describe("PortalFacturaPagosCard", () => {
  it("muestra saldo desconocido tras el error y saldo cero cuando se confirma", () => {
    saldo.mockReturnValue({ ...consulta, isError: true, refetch: reintentarSaldo });
    const vista = render(<PortalFacturaPagosCard {...props} />);
    const aviso = screen.getByRole("alert");
    expect(aviso).toHaveTextContent("Saldo no disponible");
    expect(screen.getByText("Saldo").nextElementSibling).toHaveTextContent("No disponible");
    fireEvent.click(within(aviso).getByRole("button", { name: "Reintentar" }));
    expect(reintentarSaldo).toHaveBeenCalledOnce();
    expect(reintentarPagos).not.toHaveBeenCalled();

    saldo.mockReturnValue({ ...consulta, data: { saldo: 0, pagado: 123, liquidada: true } });
    vista.rerender(<PortalFacturaPagosCard {...props} />);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Saldo").nextElementSibling).toHaveTextContent("0.00");
  });

  it("distingue los fallos de las listas sin ocultar el saldo confirmado", () => {
    pagos.mockReturnValue({ ...consulta, isError: true, refetch: reintentarPagos });
    notas.mockReturnValue({ ...consulta, isError: true, refetch: reintentarNotas });
    render(<PortalFacturaPagosCard {...props} />);
    const [avisoPagos, avisoNotas] = screen.getAllByRole("alert");
    expect(avisoPagos).toHaveTextContent("No pudimos consultar los pagos");
    expect(avisoNotas).toHaveTextContent("No pudimos consultar las notas de crédito");
    expect(screen.queryByText(/Aún no se han registrado pagos/)).toBeNull();
    fireEvent.click(within(avisoNotas).getByRole("button", { name: "Reintentar" }));
    expect(reintentarNotas).toHaveBeenCalledOnce();
    expect(reintentarPagos).not.toHaveBeenCalled();
    expect(screen.getByText("Saldo").nextElementSibling).toHaveTextContent("0.00");
  });

  it("RO-001 respeta un saldo reabierto y no confirma la etiqueta Pagada si el resumen falta", () => {
    const vigente = { saldo: 1000, pagado: 0, notasCredito: 0, numPagos: 0, liquidada: false };
    saldo.mockReturnValue({ ...consulta, data: vigente });
    const view = render(<PortalFacturaPagosCard {...props} totalFactura={1000} estadoFactura="Pagada" />);
    expect(screen.getByText("Saldo").nextElementSibling).toHaveTextContent("MXN 1,000.00");
    expect(estadoConSaldoPortal("Pagada", vigente)).toBe("Emitida");
    expect(estadoConSaldoPortal("Pagada", { ...vigente, pagado: 10, saldo: 990 })).toBe("Parcialmente pagada");
    expect(estadoConSaldoPortal("Pagada", { saldo: 0, liquidada: true })).toBe("Pagada");
    saldo.mockReturnValue({ ...consulta, data: null, refetch: reintentarSaldo });
    view.rerender(<PortalFacturaPagosCard {...props} estadoFactura="Pagada" />);
    expect(estadoConSaldoPortal("Pagada", null)).toBeNull();
    expect(screen.getByText("Saldo").nextElementSibling).toHaveTextContent("No disponible");
    expect(screen.getByRole("alert")).toHaveTextContent("Saldo no disponible");
  });

  it("RO-002 conserva la divisa original de una nota y el descuento agregado en la moneda de la factura", () => {
    notas.mockReturnValue({ ...consulta, data: [
      { id: "n1", folio: "ABC", fecha_emision: "2026-12-01", monto: 10, moneda: "USD" },
      { id: "n2", folio: "DEF", fecha_emision: "2026-12-02", monto: 15, moneda: "MXN" },
    ] });
    saldo.mockReturnValue({ ...consulta, data: { saldo: 785, pagado: 0, notasCredito: 215, numNotas: 2 } });
    render(<PortalFacturaPagosCard {...props} totalFactura={1000} />);
    expect(screen.getByText("ABC").closest("li")).toHaveTextContent("NC ABC");
    expect(screen.getByText("ABC").closest("li")).toHaveTextContent("USD 10.00");
    expect(screen.getByText("DEF").closest("li")).toHaveTextContent("NC DEF");
    expect(screen.getByText("DEF").closest("li")).toHaveTextContent("MXN 15.00");
    expect(screen.getByText("Notas de crédito").nextElementSibling).toHaveTextContent("MXN 215.00");
    expect(screen.getByText("Saldo").nextElementSibling).toHaveTextContent("MXN 785.00");
  });

  it("RO-003 identifica el REP anulado y mantiene el reemplazo vigente", () => {
    const pago = { fecha_pago: "2026-12-01", forma_pago: "03", monto: 800, monto_aplicado_factura: 800, moneda: "MXN" };
    pagos.mockReturnValue({ ...consulta, data: [
      { ...pago, id: "a", referencia: "ORIGINAL", estado_rep: "Cancelado" },
      { ...pago, id: "b", referencia: "REEMPLAZO", estado_rep: "Timbrado" },
    ] });
    saldo.mockReturnValue({ ...consulta, data: { saldo: 0, pagado: 800, numPagos: 1, liquidada: true } });
    render(<PortalFacturaPagosCard {...props} totalFactura={800} estadoFactura="Pagada" />);
    expect(screen.getByText(/ORIGINAL/).closest("li")).toHaveTextContent("REP cancelado · No aplicado al saldo");
    expect(screen.getByText(/REEMPLAZO/).closest("li")).not.toHaveTextContent("cancelado");
    expect(screen.getByText("Pagos").nextElementSibling).toHaveTextContent("MXN 800.00");
    expect(screen.getByText("Liquidada")).toBeVisible();
  });

  it.each(["Sustituida", "Cancelada"])("conserva el saldo terminal de una factura %s", (estadoFactura) => {
    saldo.mockReturnValue({ ...consulta, data: null, refetch: reintentarSaldo });
    render(<PortalFacturaPagosCard {...props} estadoFactura={estadoFactura} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Resumen de movimientos no disponible");
    expect(screen.getByText("Saldo").nextElementSibling).toHaveTextContent("0.00");
  });
});
