import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { construirFilaReconciliacion, construirResumen } from "@/lib/domain/versionadoCotizacion";
import { TabConciliacion } from "../TabConciliacion";

const deps = vi.hoisted(() => ({ consulta: vi.fn(), descargar: vi.fn() }));
vi.mock("@/features/embarques/hooks/useEmbarqueTarifaInfo", () => ({ useEmbarqueTarifaInfo: () => ({}) }));
vi.mock("@/features/embarques/hooks/useReconciliacion3Columnas", () => ({ useReconciliacion3Columnas: deps.consulta }));
vi.mock("@/features/embarques/hooks/useUmbralesReconciliacion", () => ({ useUmbralesReconciliacion: () => undefined }));
vi.mock("@/lib/ui/notifyCsvExport", () => ({ downloadCsvWithFeedback: deps.descargar }));
vi.mock("../ExpedienteContable", () => ({ ExpedienteContable: () => null }));
vi.mock("@/components/shared/DataTable", () => ({
  defineColumns: (columns: unknown[]) => columns,
  DataTable: ({ columns }: { columns: { id: string; header: string }[] }) => <table><thead><tr>
    {columns.map(column => <th key={column.id}>{column.header}</th>)}
  </tr></thead></table>,
}));

const filas = [construirFilaReconciliacion({ concepto: "Flete", moneda: "MXN", cotizado: 1700, refrescado: 1700, real: 2000 })];
beforeEach(() => {
  deps.consulta.mockReset();
  deps.descargar.mockReset();
});

it("un destino complementario muestra presupuesto y facturado sin cotización", () => {
  deps.consulta.mockReturnValue({ data: { complementaria: true, tiene_cotizacion: false, version_aceptada: null, filas, resumen: construirResumen(filas) } });
  render(<TabConciliacion embarqueId="destino" destinoComplementario />);
  expect(deps.consulta).toHaveBeenCalledWith("destino", undefined, true);
  expect(screen.getByRole("heading", { name: "Conciliación de costos de la fusión" })).toBeVisible();
  expect(screen.getByRole("columnheader", { name: "Presupuesto" })).toBeVisible();
  expect(screen.queryByRole("columnheader", { name: "Refrescado" })).toBeNull();
  expect(screen.getByText("Presupuesto total")).toBeVisible();
  expect(screen.getByText("Consulta las facturas y los pagos en su expediente original.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Exportar CSV" }));
  expect(deps.descargar).toHaveBeenCalledWith(expect.objectContaining({ csv: expect.stringContaining("Presupuesto") }));
});

it("la conciliación ordinaria conserva sus columnas y versión cotizada", () => {
  deps.consulta.mockReturnValue({ data: { tiene_cotizacion: true, version_aceptada: 2, filas, resumen: construirResumen(filas) } });
  render(<TabConciliacion embarqueId="ordinario" />);
  expect(screen.getByRole("columnheader", { name: "Refrescado" })).toBeVisible();
  expect(screen.getByText(/Versión cotizada aceptada/)).toBeVisible();
});
