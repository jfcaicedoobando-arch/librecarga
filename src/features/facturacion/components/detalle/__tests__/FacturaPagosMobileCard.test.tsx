import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FacturaPagosMobileCard } from "../FacturaPagosMobileCard";

describe("FacturaPagosMobileCard", () => {
  it("muestra fecha, forma de pago y monto", () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
      <FacturaPagosMobileCard
        row={{
          id: "1",
          fecha_pago: "2026-01-01",
          monto: 500,
          monto_aplicado_factura: 500,
          moneda: "MXN",
          forma_pago: "03",
          referencia: "REF-1",
        }}
        facturaId="f1"
        monedaFactura="MXN"
        canEdit={true}
        onEliminar={vi.fn()}
        onCancelarRep={vi.fn()}
        onPreviewRep={vi.fn()}
      />
      </QueryClientProvider>,
    );
    expect(screen.getByText("REF-1")).toBeInTheDocument();
    expect(screen.getByText("Recibido y aplicado")).toBeVisible();
    expect(screen.getByText("MXN 500.00")).toBeVisible();
  });

  it("conserva el importe íntegro y permite que las acciones pasen a otra línea", () => {
    const onPreviewRep = vi.fn();
    render(<QueryClientProvider client={new QueryClient()}>
      <FacturaPagosMobileCard
        row={{ id: "p1", fecha_pago: "2026-12-22", monto: 1228500, monto_aplicado_factura: 63000,
          moneda: "MXN", forma_pago: "03", estado_rep: "Timbrado", serie_rep: "REP-", folio_rep: 10572, uuid_rep: "uuid-vigente" }}
        facturaId="f1" monedaFactura="USD" canEdit onEliminar={vi.fn()} onCancelarRep={vi.fn()}
        onPreviewRep={onPreviewRep}
      />
    </QueryClientProvider>);
    const monto = screen.getByText("MXN 1,228,500.00");
    expect(monto.parentElement?.parentElement).toHaveClass("flex-col");
    expect(monto).toHaveClass("whitespace-normal", "overflow-visible");
    expect(screen.getByText("USD 63,000.00")).toHaveClass("whitespace-normal", "overflow-visible");
    const menu = screen.getByRole("button", { name: "Más acciones del pago" });
    expect(menu.parentElement?.parentElement).toHaveClass("flex-wrap");
    expect(menu).toHaveClass("size-11");
    fireEvent.click(screen.getByRole("button", { name: "Previsualizar PDF del REP" }));
    expect(onPreviewRep).toHaveBeenCalledWith("p1", "REP-10572", "uuid-vigente");
  });
});
