import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { buildFilasReconciliacion, calcularResumenPorEstatus, calcularResumenPorMoneda } from "@/features/embarques/services/reconciliacionCostos.helpers";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { CuerpoTabla, HeaderPanel, ResumenGrid } from "../ConciliacionDetalleSections";
import { TotalesMonedaFooter } from "../ConciliacionDetalleCuerpoTabla";
import { FilaRenglon } from "../ConciliacionDetalleFilaRenglon";

const filas = buildFilasReconciliacion(
  [{ id: "a", concepto: "Flete", proveedor_nombre: "Logística Regia", moneda: "USD", monto: 100, estado_liquidacion: "Pendiente" }],
  [{ monto: 872.61, concepto_costo_id: "a", descripcion: "Flete MTY", proveedor_facturas: { id: "f1", folio_proveedor: "MTY-1", estado: "Vigente", moneda: "MXN", tipo_cambio_usd: null, deleted_at: null } }],
);
const totales = calcularResumenPorMoneda(filas);
const costosHref = "/embarques/e1?tab=costos";

describe("ConciliacionDetalle sin TC", () => {
  it("KPI y footer muestran N/D y pendientes, no ahorro", () => {
    render(<ResumenGrid totalesPorMoneda={totales} resumenEstatus={calcularResumenPorEstatus(filas)} huerfanas={0} />);
    const kpi = screen.getByTestId("kpi-moneda-USD");
    expect(within(kpi).getAllByText("N/D")).toHaveLength(2);
    expect(screen.getByText("Pendiente de TC")).toBeInTheDocument();
  });

  it("fila N/D y factura en MXN con motivo", () => {
    render(<MemoryRouter><CuerpoTabla isLoading={false} filas={filas} expandidos={new Set(["a"])} onToggle={() => {}} costosHref={costosHref} totalesPorMoneda={totales} /></MemoryRouter>);
    const partida = screen.getByTestId("partida-excluida");
    expect(partida.textContent).toMatch(/872\.61/);
    expect(partida.textContent).toMatch(/sin tipo de cambio/);
    expect(partida.textContent).not.toMatch(/\$0\.00/);
    expect(within(partida).getByRole("link", { name: /Ver factura de proveedor MTY-1/ })).toHaveAttribute("href", "/compras/facturas/f1");
    expect(screen.getByRole("button", { name: "Ocultar partidas de Flete" })).toHaveAttribute("aria-expanded", "true");
    const footer = screen.getByTestId("total-moneda-USD");
    expect(footer.textContent).toMatch(/N\/D/);
    expect(footer.textContent).toMatch(/pendiente\(s\) de tipo de cambio/);
  });

  it("señala las partidas sin vínculo como no disponibles si falla sólo ese conteo", () => {
    render(<ResumenGrid totalesPorMoneda={totales} resumenEstatus={calcularResumenPorEstatus(filas)} />);
    expect(screen.getByText("Partidas sin vínculo válido").parentElement).toHaveTextContent("No disponible");
    expect(screen.getByTestId("kpi-moneda-USD")).toBeVisible();
  });

  it("identifica la navegación a los costos de un renglón sin factura", () => {
    const sinFactura = buildFilasReconciliacion(
      [{ id: "a", concepto: "Flete", proveedor_nombre: "Proveedor QA", moneda: "USD", monto: 100, estado_liquidacion: "Pendiente" }],
      [],
    );
    render(
      <MemoryRouter>
        <CuerpoTabla isLoading={false} filas={sinFactura} expandidos={new Set()} onToggle={() => {}} costosHref={costosHref}
          totalesPorMoneda={calcularResumenPorMoneda(sinFactura)} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Abrir costos del embarque" })).toHaveAttribute("href", costosHref);
  });

  it("ConciliacionDetalleSections HeaderPanel usa token card-title y tracking-normal en SheetTitle mono", () => {
    render(
      <Sheet open>
        <SheetContent>
          <HeaderPanel
            embarque={{
              embarque_id: "e1", expediente: "EXP-2026-01", cliente_nombre: "Cliente QA",
              estado: "En tránsito", moneda: "USD", estado_conciliacion: "parcial",
              cotizado: 100, real: 50, diferencia: -50, desviacion_pct: -50,
              cobertura: 0.5, pendiente: 50, conceptos_pendientes: 1,
            } as unknown as Parameters<typeof HeaderPanel>[0]["embarque"]}
            onOpenEmbarque={() => {}}
          />
        </SheetContent>
      </Sheet>,
    );
    const title = screen.getByRole("heading", { name: "EXP-2026-01" });
    expect(title).toHaveClass("font-mono", "text-card-title", "tracking-normal");
  });

  it("ConciliacionDetalleCuerpoTabla TotalesMonedaFooter usa text-label en avisos de sin factura y ajuste", () => {
    render(
      <TotalesMonedaFooter
        totalesPorMoneda={[{
          moneda: "USD", cotizado: 100, real: 0, diferencia: null, desviacion_pct: null,
          pendientes_tc: 1, sin_factura: 2, ajustes_no_comparables: 1,
        }]}
      />,
    );
    expect(screen.getByText(/pendiente\(s\) de tipo de cambio/)).toHaveClass("text-label");
    expect(screen.getByText(/sin factura: fuera de la variación/)).toHaveClass("text-label");
    expect(screen.getByText(/ajuste\(s\) sin base comparable/)).toHaveClass("text-label");
  });

  it("ConciliacionDetalleFilaRenglon usa fallbacks text-label sin proveedor ni motivo explícito", () => {
    render(
      <MemoryRouter>
        <table>
          <tbody>
            <FilaRenglon
              fila={{
                concepto_costo_id: "c-fallback",
                concepto: "Maniobra",
                proveedor_nombre: "",
                moneda: "USD",
                cotizado: 100,
                real_facturado: 0,
                diferencia: 0,
                desviacion_pct: 0,
                estado_liquidacion: "Pendiente",
                estatus_renglon: "no_comparable",
                vinculos_excluidos: 1,
                facturas: [{
                  proveedor_factura_id: "f-ex",
                  folio_interno: null,
                  folio_proveedor: "EX-1",
                  fecha_emision: "2026-10-01",
                  fecha_vencimiento: null,
                  estatus_pago: null,
                  descripcion: "Sin TC",
                  monto: 0,
                  monto_original: 500,
                  moneda: "MXN",
                  excluida: true,
                  motivo_exclusion: undefined,
                }],
              }}
              expandido
              onToggle={() => {}}
              costosHref={costosHref}
            />
          </tbody>
        </table>
      </MemoryRouter>,
    );
    expect(screen.getByText("-")).toHaveClass("text-label");
    expect(within(screen.getByTestId("partida-excluida")).getByText("Pendiente de tipo de cambio")).toHaveClass("text-label");
  });
});
