/** @vitest-environment jsdom */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { FacturaConceptosTable } from "../FacturaConceptosTable";
import { formatCurrency } from "@/lib/formatters";

const live = { descripcion: "Servicio", cantidad: 1, precio_unitario: 100, total: 100,
  tipo_iva: "gravado_16" as const, tasa_ret_isr: 0.1, tasa_ret_iva: 0.04, monto_ret_isr: 10, monto_ret_iva: 4 };

describe("AUD118: retenciones del documento emitido", () => {
  it("conserva el total de la factura cuando no hay desglose ni snapshot", () => {
    render(<FacturaConceptosTable moneda="USD" snapshot={null} conceptos={[]} subtotal={100} iva={16} total={116} />);
    expect(screen.getByRole("heading", { name: "Desglose de conceptos" })).toBeVisible();
    expect(screen.getByText(/Consulta el PDF/)).toBeVisible();
    expect(screen.getByText(formatCurrency(116, "USD"))).toBeVisible();
  });
  it("explica ambas tasas/importes por línea y resta ambas retenciones en totales", () => {
    render(<FacturaConceptosTable snapshot={null} moneda="MXN" conceptos={[live]} subtotal={100} iva={16} total={102} retIsr={10} retIva={4} />);
    expect(screen.getAllByText(/Ret\. ISR 10%:/)).toHaveLength(2);
    expect(screen.getAllByText(/Ret\. IVA 4%:/)).toHaveLength(2);
    expect(screen.getByText("Retención ISR")).toBeInTheDocument();
    expect(screen.getByText("Retención IVA")).toBeInTheDocument();
    expect(screen.getByText(formatCurrency(-10, "MXN"))).toBeInTheDocument();
    expect(screen.getByText(formatCurrency(-4, "MXN"))).toBeInTheDocument();
    expect(screen.getByText(formatCurrency(102, "MXN"))).toBeInTheDocument();
  });
  it("fallback al snapshot conserva retenciones sin confundir traslado IVA", () => {
    render(<FacturaConceptosTable moneda="USD" subtotal={100} iva={16} total={102} snapshot={{ conceptos: [{
      descripcion: "Servicio", cantidad: 1, precio_unitario: 100, importe: 100,
      product: { taxes: [{ type: "IVA", rate: 0.16 }, { type: "ISR", rate: 0.1, withholding: true }, { type: "IVA", rate: 0.04, withholding: true }] },
    }] }} />);
    expect(screen.getAllByText(/Ret\. ISR 10%:/)).toHaveLength(2);
    expect(screen.getAllByText(/Ret\. IVA 4%:/)).toHaveLength(2);
    expect(screen.getAllByText("16%")).toHaveLength(2);
    expect(screen.getByText(formatCurrency(-10, "USD"))).toBeInTheDocument();
  });
  it("sin retenciones no inventa descuentos", () => {
    render(<FacturaConceptosTable moneda="MXN" snapshot={null} conceptos={[{ ...live, tasa_ret_isr: 0, tasa_ret_iva: 0, monto_ret_isr: 0, monto_ret_iva: 0 }]} subtotal={100} iva={16} total={116} />);
    expect(screen.queryByText("Retención ISR")).not.toBeInTheDocument();
    expect(screen.queryByText("Retención IVA")).not.toBeInTheDocument();
  });
  it("muestra el ISR agrupado de la factura aunque difiera de sumar los renglones redondeados", () => {
    const linea = {
      ...live, precio_unitario: 100.4, total: 100.4,
      tasa_ret_isr: 0.0125, monto_ret_isr: 1.26, tasa_ret_iva: 0, monto_ret_iva: 0,
    };
    render(<FacturaConceptosTable snapshot={null} moneda="MXN" conceptos={[linea, linea]}
      subtotal={200.8} iva={32.13} total={230.42} retIsr={2.51} retIva={0} />);
    expect(screen.getByText(formatCurrency(-2.51, "MXN"))).toBeInTheDocument();
    expect(screen.getByText(formatCurrency(230.42, "MXN"))).toBeInTheDocument();
    expect(screen.queryByText(formatCurrency(-2.52, "MXN"))).not.toBeInTheDocument();
  });
});
