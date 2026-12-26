import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type { FacturaFormValues } from "@/features/cxp/types";
import { TooltipProvider } from "@/components/ui/tooltip";
import { NcSatBadge } from "../NcSatBadge";
import { FechasEImportesBlock } from "../FacturaProveedorFechasImportes";
import { NuevaNotaCreditoFormFields } from "../NuevaNotaCreditoFormFields";
import { BitacoraTesoreriaExportButtons } from "../BitacoraTesoreriaExportButtons";
import { ConciliacionPagoCell } from "../ConciliacionPagoCell";
import { PagoTarjeta, type PagoRow } from "../DialogDetallePagosProveedor.fila";
import { ComprasCapturaTrend } from "../../routes/_sections/ComprasCapturaTrend";
import { hoyMx } from "@/lib/date/mx";

const h = vi.hoisted(() => ({ pending: false, mutate: vi.fn(), candidatos: [] as unknown[] }));

vi.mock("@/features/cxp/hooks/useVerificarUuidNcSat", () => ({
  useVerificarUuidNcSat: () => ({ isPending: h.pending, mutate: h.mutate }),
}));
vi.mock("@/features/cxp/hooks/useConciliacionPagoCellController", () => ({
  useConciliacionPagoCellController: () => ({
    open: true, setOpen: vi.fn(),
    candidatos: { data: h.candidatos, isLoading: false },
    vincular: { mutate: vi.fn(), isPending: false },
    desvincular: { mutate: vi.fn(), isPending: false },
  }),
}));

describe("R6 CxP componentes y accesibilidad", () => {
  it("NcSatBadge usa área táctil móvil y tabIndex=0 al estar deshabilitado por carga", () => {
    h.pending = true;
    const { rerender } = render(
      <TooltipProvider><NcSatBadge facturaId="f1" ncId="n1" uuidFiscal="uuid-1" /></TooltipProvider>,
    );
    const btn = screen.getByRole("button", { name: "Verificar en SAT" });
    expect(btn).toBeDisabled();
    expect(btn.className).toContain("min-h-11");
    expect(btn.className).toContain("md:min-h-6");
    expect(btn.parentElement).toHaveAttribute("tabindex", "0");

    h.pending = false;
    rerender(<TooltipProvider><NcSatBadge facturaId="f1" ncId="n1" uuidFiscal="uuid-1" /></TooltipProvider>);
    expect(screen.getByRole("button", { name: "Verificar en SAT" }).parentElement).not.toHaveAttribute("tabindex");
  });

  it("FechasEImportesBlock notifica onEmisionInvalidChange cuando la fecha es inválida", () => {
    const onEmisionInvalidChange = vi.fn();
    const values: FacturaFormValues = {
      provId: "p1", provNombre: "Prov", categoriaId: "", folio: "A-1", emision: hoyMx(),
      diasCredito: 0, vencimiento: hoyMx(), moneda: "MXN", tc: "", subtotal: "100", iva: "16",
      ieps: "", retenciones: "", notas: "",
    };
    render(
      <FechasEImportesBlock values={values} onChange={vi.fn()} onEmisionInvalidChange={onEmisionInvalidChange} />,
    );
    const input = screen.getByRole("textbox", { name: "Emisión" });
    fireEvent.change(input, { target: { value: "31/02/2026" } });
    fireEvent.blur(input);
    expect(onEmisionInvalidChange).toHaveBeenLastCalledWith(true);
  });

  it("NuevaNotaCreditoFormFields aplica font-mono al folio y valida fecha futura", () => {
    const onFechaInvalidChange = vi.fn();
    render(
      <NuevaNotaCreditoFormFields
        origen={{ mode: "manual", facturaId: "f1", onClearCfdi: vi.fn(), onModeChange: vi.fn(), parsedCfdi: null, onCfdiParsed: vi.fn() }}
        datos={{
          folio: "NC-9", onFolioChange: vi.fn(), fecha: hoyMx(), onFechaChange: vi.fn(),
          onFechaInvalidChange, subtotal: "100", onSubtotalChange: vi.fn(), monto: "116",
          onMontoChange: vi.fn(), motivo: "Descuento", onMotivoChange: vi.fn(), descripcion: "", onDescripcionChange: vi.fn(),
        }}
        divisa={{ monedaFactura: "MXN", saldoFactura: 200, moneda: "MXN", onMonedaChange: vi.fn(), tipoCambio: "", onTipoCambioChange: vi.fn() }}
      />,
    );
    expect(screen.getByLabelText("Folio NC *").className).toContain("font-mono");
    const fecha = screen.getByRole("textbox", { name: /Fecha/i });
    fireEvent.change(fecha, { target: { value: "31/12/2099" } });
    fireEvent.blur(fecha);
    expect(onFechaInvalidChange).toHaveBeenLastCalledWith(true);
  });

  it("BitacoraTesoreriaExportButtons agrega tabIndex=0 sólo cuando los botones están deshabilitados", () => {
    const { rerender } = render(
      <TooltipProvider><BitacoraTesoreriaExportButtons facturaId="f1" folio="FP-1" filas={[]} /></TooltipProvider>,
    );
    expect(screen.getByRole("button", { name: "CSV" }).parentElement).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("button", { name: "Exportar PDF" }).parentElement).toHaveAttribute("tabindex", "0");

    rerender(
      <TooltipProvider>
        <BitacoraTesoreriaExportButtons
          facturaId="f1" folio="FP-1"
          filas={[{ fecha: "2026-10-01", evento: "Alta", usuario: "Ana", detalle: "OK" } as never]}
        />
      </TooltipProvider>,
    );
    expect(screen.getByRole("button", { name: "CSV" }).parentElement).not.toHaveAttribute("tabindex");
    expect(screen.getByRole("button", { name: "Exportar PDF" }).parentElement).not.toHaveAttribute("tabindex");
  });

  it("ConciliacionPagoCell aplica font-mono a la referencia bancaria en candidatos", () => {
    h.candidatos = [{
      id: "m1", fecha: "2026-10-01", concepto: "Transfer", referencia: "SPEI-9988",
      cargo: 100, moneda_cuenta: "MXN", delta_monto: 0, delta_dias: 0,
    }];
    render(
      <ConciliacionPagoCell pagoId="p1" fechaPago="2026-10-01" monto={100} cuentaBancariaId="c1" movimiento={null} />,
    );
    expect(screen.getByText("SPEI-9988").className).toContain("font-mono");
  });

  it("PagoTarjeta formatea tipo de cambio es-MX y aplica font-mono a la referencia", () => {
    const pago: PagoRow = {
      id: "pg1", fecha_pago: "2026-10-03", metodo_pago: "Transferencia",
      referencia: "SPEI-4321", monto: 100, moneda: "USD", tipo_cambio_usd: 18.5,
      diferencia_cambiaria_mxn: 0, cuenta_bancaria_id: null,
    };
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
      <ul><PagoTarjeta pago={pago} canEdit={false} onEliminar={vi.fn()} /></ul>
    </MemoryRouter></QueryClientProvider>);
    expect(screen.getByText("SPEI-4321").className).toContain("font-mono");
    expect(screen.getByText(/Tipo de cambio · 18\.5000/)).toBeVisible();
  });

  it("ComprasCapturaTrend renderiza la gráfica con datos recientes usando tokens CHART_TICK", () => {
    const { container } = render(
      <ComprasCapturaTrend rows={[{ fecha_emision: hoyMx() }]} />,
    );
    expect(screen.getByText("Captura últimos 14 días")).toBeVisible();
    expect(screen.getByText(/1 facturas · promedio/)).toBeVisible();
    expect(container.querySelector(".recharts-responsive-container")).toBeInTheDocument();
  });
});
