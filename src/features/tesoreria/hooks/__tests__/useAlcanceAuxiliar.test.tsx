import { expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { useAlcanceAuxiliar } from "../useAlcanceAuxiliar";
import { auxiliarCsv } from "../../services/auxiliarCsv";
import { AlcanceAuxiliar } from "../../routes/_sections/AlcanceAuxiliar";
import { ResumenConciliacionCards } from "../../components/ResumenConciliacionCards";

const mocks = vi.hoisted(() => ({ listar: vi.fn(), descargar: vi.fn(), fallo: vi.fn() }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifyError: mocks.fallo }));
vi.mock("@/lib/downloadBlob", () => ({ descargarBlob: mocks.descargar }));
vi.mock("@/features/tesoreria/services", () => ({ listarMovimientos: mocks.listar }));
vi.mock("@/features/tesoreria/hooks", () => import("../useTesoreriaMovimientos"));

function registros(fecha: string, registrados: number, pendientes: number) {
  return Array.from({ length: registrados + pendientes }, (_, i) => ({
    fecha, id: fecha + i, estado_conciliacion: i < registrados ? "Conciliado" : "Pendiente",
    cargo: i % 2 === 0 ? 0.64 : 0, abono: i % 2 === 0 ? 0 : 1, concepto: "=SUM(A1)",
  }));
}

function Vista({ moneda = "USD", mes = "2026-08" }: { moneda?: string; mes?: string }) {
  const v = useAlcanceAuxiliar("cuenta", mes, "2026-08-01");
  return <>
    <AlcanceAuxiliar vista={v} moneda={moneda} mes={mes} apertura="2026-08-01" />
    <ResumenConciliacionCards resumen={v.resumen.data} moneda={moneda} seleccion={v}
      isLoading={v.resumen.isLoading} isError={v.resumen.isError} retrying={false} onRetry={vi.fn()} />
    <output>{v.filas.data?.length} filas</output>
    <pre data-testid="csv">{auxiliarCsv(v.filas.data ?? [], moneda, v.alcance)}</pre>
  </>;
}

it("AG05 comparte filas y centavos en los tres periodos, filtros y CSV sin volver a leer al filtrar", async () => {
  const datos = [...registros("2026-07-01", 54, 0), ...registros("2026-08-31", 103, 3), ...registros("2026-09-01", 282, 4)];
  mocks.listar.mockImplementation(async f => datos.filter(m => (!f.desde || m.fecha >= f.desde) && (!f.hasta || m.fecha <= f.hasta)));
  render(<QueryClientProvider client={new QueryClient()}>
    <NuqsTestingAdapter hasMemory searchParams="?estado=Conciliado"><Vista /></NuqsTestingAdapter>
  </QueryClientProvider>);
  const pulsar = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));
  const comprobar = async (n: number) => {
    await screen.findByText(n + " filas", {}, { timeout: 4000 });
    expect(screen.getByTestId("csv").textContent?.split("\n")).toHaveLength(n + 1);
    expect(screen.getByRole("button", { name: "Exportar selección CSV (" + n + ")" })).toBeEnabled();
  };
  await comprobar(103);
  expect(mocks.listar).toHaveBeenCalledExactlyOnceWith({ cuenta_bancaria_id: "cuenta", estado: "todos", desde: "2026-08-01", hasta: "2026-08-31" });
  expect(screen.getByTestId("csv")).toHaveTextContent("'=SUM(A1)");
  pulsar(/Movimientos 106/);
  await comprobar(106);
  pulsar(/Cargos sin pago USD 0.64/);
  await comprobar(1);
  pulsar(/Abonos sin pago USD 2.00/);
  await comprobar(2);
  pulsar(/Sin pago asociado 3/);
  await comprobar(3);
  pulsar(/Registrados o vinculados 103/);
  await comprobar(103);
  pulsar(/Desde el saldo inicial/);
  await comprobar(385);
  expect(screen.getByRole("button", { name: /Movimientos 392/ })).toBeVisible();
  pulsar(/Todo el histórico/);
  await comprobar(439);
  expect(screen.getByRole("button", { name: /Movimientos 446/ })).toBeVisible();
  pulsar(/Exportar selección/);
  await waitFor(() => expect(mocks.descargar).toHaveBeenCalledOnce());
  mocks.descargar.mockImplementationOnce(() => { throw new Error("No se pudo descargar"); });
  pulsar(/Exportar selección/);
  expect(mocks.fallo).toHaveBeenCalledWith(undefined, expect.objectContaining({ method: "AUXILIAR_CSV" }));
  expect(mocks.listar).toHaveBeenCalledTimes(3);
});

it("Evergreen y Quimcelt P241 se cuentan una sola vez, dejando otro abono de MXN 63,000 sin pago", async () => {
  const pago = { fecha: "2026-12-07", cargo: 0, estado_conciliacion: "Pendiente" };
  mocks.listar.mockResolvedValueOnce([
    ...registros("2026-12-01", 2, 0),
    { ...pago, id: "quimcelt", concepto: "Quimcelt 848 y 957", abono: 63220, repAgrupado: { folio: "P241" } },
    { ...pago, id: "evergreen", concepto: "Evergreen BBVA 9430", abono: 63000, reintegroConciliado: true },
    { ...pago, id: "otro", concepto: "Otro abono", abono: 63000 },
  ]);
  render(<QueryClientProvider client={new QueryClient()}>
    <NuqsTestingAdapter hasMemory><Vista moneda="MXN" mes="2026-12" /></NuqsTestingAdapter>
  </QueryClientProvider>);
  await screen.findByRole("button", { name: "Movimientos 5" });
  expect(screen.getByRole("button", { name: "Sin pago asociado 1" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Abonos sin pago MXN 63,000.00" })).toBeVisible();
  expect(screen.getByTestId("csv")).toHaveTextContent("Otro abono");
  expect(screen.getByTestId("csv")).not.toHaveTextContent("Quimcelt");
  expect(screen.getByTestId("csv")).not.toHaveTextContent("Evergreen");
  fireEvent.click(screen.getByRole("button", { name: "Registrados o vinculados 4" }));
  await screen.findByText("4 filas");
  expect(screen.getByTestId("csv")).toHaveTextContent("Cobrado · REP P241");
  expect(screen.getByTestId("csv")).toHaveTextContent("Reintegro conciliado");
  expect(screen.getByTestId("csv")).not.toHaveTextContent("Otro abono");
});
