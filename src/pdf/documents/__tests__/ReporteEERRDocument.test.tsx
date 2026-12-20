import { describe, it, expect } from "vitest";
import { ReporteEERRDocument } from "../ReporteEERRDocument";
import { render } from "@testing-library/react";

const mockData = {
  ingresos: [],
  costos: [],
  totalIngresos: { total: 100000, porModo: {} },
  totalCostos: { total: 70000, porModo: {} },
  utilidad: { total: 30000, porModo: {} },
  margen: { total: 30, porModo: {} },
} as any;

describe("ReporteEERRDocument", () => {
  it("preserva advertencia provisional de NC históricas sin base", () => {
    const { container } = render(<ReporteEERRDocument periodo="2026-10" fuente="facturas" data={{ ...mockData, notas_proveedor_sin_base: ["legacy"] }} />);
    expect(container.textContent).toContain("Reporte provisional");
    expect(container.textContent).toContain("quedaron fuera del gasto");
  });

  it("muestra título, período y leyenda 'Operativa' para fuente=embarques", () => {
    const { container } = render(
      <ReporteEERRDocument periodo="2023-01" fuente="embarques" data={mockData} />,
    );
    const text = container.textContent ?? "";
    expect(text).toContain("Estado de Resultados");
    expect(text).toContain("2023-01");
    expect(text).toContain("Operativa");
    expect(text).toContain("Ingresos");
    expect(text).toContain("Costos");
    expect(text).toContain("30.0%");
  });

  it("muestra leyenda 'Devengada' para fuente=facturas", () => {
    const { container } = render(
      <ReporteEERRDocument periodo="2023-01" fuente="facturas" data={mockData} />,
    );
    expect(container.textContent ?? "").toContain("Devengada");
  });

  it("FIN-H2: exporta gastos operativos, total gastos operativos, utilidad y margen operativo %", () => {
    const dataConGastos = {
      ...mockData,
      gastosOperativos: [
        { concepto: "Renta oficina", total: 10000, porModo: { "Marítimo": 0, "Aéreo": 0, "Terrestre": 0, "Otros": 10000 } },
      ],
      totalGastosOperativos: { total: 10000, porModo: { "Marítimo": 0, "Aéreo": 0, "Terrestre": 0, "Otros": 10000 } },
      utilidadOperativa: { total: 20000, porModo: { "Marítimo": 0, "Aéreo": 0, "Terrestre": 0, "Otros": 20000 } },
      margenOperativo: { total: 20, porModo: { "Marítimo": 0, "Aéreo": 0, "Terrestre": 0, "Otros": 20 } },
    } as any;
    const { container } = render(
      <ReporteEERRDocument periodo="2026-10" fuente="facturas" data={dataConGastos} />,
    );
    const text = container.textContent ?? "";
    expect(text).toContain("Gastos operativos");
    expect(text).toContain("Renta oficina");
    expect(text).toContain("TOTAL GASTOS OPERATIVOS");
    expect(text).toContain("UTILIDAD OPERATIVA");
    expect(text).toContain("MARGEN OPERATIVO %");
    expect(text).toContain("20.0%");
  });
});
