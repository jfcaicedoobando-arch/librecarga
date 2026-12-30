import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { afterEach, expect, it, vi } from "vitest";
import { LibroPagosToolbar } from "../../routes/_sections/LibroPagosToolbar";
import { useFiltrosLibroPagosUrl } from "../useFiltrosLibroPagosUrl";

function Barra() {
  const { rango, setRango, filtros, actualizarFiltros } = useFiltrosLibroPagosUrl();
  return <LibroPagosToolbar cuentas={[]} monedas={["USD"]} metodos={[]}
    rango={rango} onRangoChange={setRango} filtros={filtros} onFiltrosChange={actualizarFiltros} />;
}

afterEach(() => { vi.useRealTimers(); });

it.each([
  ["Mes", "01/02/2024", "29/02/2024", null, null],
  ["Trimestre", "01/01/2024", "31/03/2024", "2024-01-01", "2024-03-31"],
  ["Año", "01/01/2024", "31/12/2024", "2024-01-01", "2024-12-31"],
] as const)("el atajo %s conserva la moneda y omite las fechas predeterminadas de la URL", async (nombre, desde, hasta, inicio, fin) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2024, 1, 29, 23, 59));
  const onUrlUpdate = vi.fn();
  render(<NuqsTestingAdapter searchParams="?desde=2023-12-01&hasta=2023-12-31&moneda=USD" hasMemory onUrlUpdate={onUrlUpdate}>
    <Barra />
  </NuqsTestingAdapter>);
  expect(screen.getByRole("textbox", { name: "Desde" })).toHaveValue("01/12/2023");
  fireEvent.click(screen.getByRole("button", { name: nombre }));
  await waitFor(() => expect(onUrlUpdate).toHaveBeenCalled());
  const params: URLSearchParams = onUrlUpdate.mock.lastCall?.[0].searchParams;
  expect([params.get("desde"), params.get("hasta"), params.get("moneda")]).toEqual([inicio, fin, "USD"]);
  expect(screen.getByRole("textbox", { name: "Desde" })).toHaveValue(desde);
  expect(screen.getByRole("textbox", { name: "Hasta" })).toHaveValue(hasta);
});
