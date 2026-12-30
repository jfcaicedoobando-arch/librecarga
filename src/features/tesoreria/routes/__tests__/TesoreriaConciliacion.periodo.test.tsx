import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { expect, it, vi } from "vitest";
import TesoreriaConciliacion from "../TesoreriaConciliacion";
import type { ConciliacionCuenta } from "../_sections/ConciliacionCuenta";

vi.mock("../_sections/ConciliacionCuenta", () => ({
  ConciliacionCuenta({ cambiarCuenta, cambiarPeriodo, periodo, linea, cambiarLinea }: Parameters<typeof ConciliacionCuenta>[0]) {
    return (
      <>
        <p>Periodo {periodo}</p>
        {linea && <p>Cargo seleccionado {linea}</p>}
        <button onClick={() => cambiarPeriodo?.("2026-08")}>Consultar agosto</button>
        <button onClick={() => cambiarLinea?.(linea ? "" : "l57")}>Alternar detalle</button>
        <button onClick={() => cambiarCuenta("c2")}>Otra cuenta</button>
        <button onClick={() => cambiarLinea?.("l58")}>Otro movimiento</button>
      </>
    );
  },
}));

it.each([
  ["Alternar detalle", "c1", "2026-07", null],
  ["Otra cuenta", "c2", "2026-07", null],
  ["Otro movimiento", "c1", "2026-07", "l58"],
  ["Consultar agosto", "c1", "2026-08", null],
] as const)("descarta la propuesta anterior al navegar con %s", async (nombre, cuenta, mes, linea) => {
  const onUrlUpdate = vi.fn();
  render(<NuqsTestingAdapter searchParams="?cuenta=c1&mes=2026-07&linea=l57&fx=anterior&ag19=cobro" onUrlUpdate={onUrlUpdate} hasMemory>
    <TesoreriaConciliacion />
  </NuqsTestingAdapter>);
  fireEvent.click(screen.getByRole("button", { name: nombre }));
  await waitFor(() => expect(onUrlUpdate).toHaveBeenCalledOnce());
  const params = onUrlUpdate.mock.lastCall?.[0].searchParams;
  expect(params.get("cuenta")).toBe(cuenta);
  expect(params.get("mes")).toBe(mes);
  expect(params.get("linea")).toBe(linea);
  expect(params.has("fx")).toBe(false);
  expect(params.has("ag19")).toBe(false);
});

it("abrir y cerrar una línea conserva el mes y la cuenta en la URL", async () => {
  const onUrlUpdate = vi.fn();
  render(<NuqsTestingAdapter searchParams="?cuenta=c1&mes=2026-07" onUrlUpdate={onUrlUpdate} hasMemory>
    <TesoreriaConciliacion />
  </NuqsTestingAdapter>);
  fireEvent.click(screen.getByText("Alternar detalle"));
  await waitFor(() => expect(onUrlUpdate.mock.lastCall?.[0].searchParams.get("linea")).toBe("l57"));
  expect(screen.getByText("Cargo seleccionado l57")).toBeVisible();
  fireEvent.click(screen.getByText("Alternar detalle"));
  await waitFor(() => expect(onUrlUpdate.mock.lastCall?.[0].searchParams.has("linea")).toBe(false));
  expect(onUrlUpdate.mock.lastCall?.[0].searchParams.toString()).toBe("cuenta=c1&mes=2026-07");
});

it("al elegir otro mes conserva la cuenta y descarta el cargo del mes anterior", async () => {
  const onUrlUpdate = vi.fn();
  render(
    <NuqsTestingAdapter searchParams="?cuenta=c1&mes=2026-07&linea=l1" onUrlUpdate={onUrlUpdate} hasMemory>
      <TesoreriaConciliacion />
    </NuqsTestingAdapter>,
  );
  expect(screen.getByText("Periodo 2026-07")).toBeInTheDocument();
  expect(screen.getByText("Cargo seleccionado l1")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Consultar agosto" }));
  await waitFor(() => expect(onUrlUpdate).toHaveBeenCalled());
  const params = onUrlUpdate.mock.lastCall?.[0].searchParams;
  expect(params?.get("cuenta")).toBe("c1");
  expect(params?.get("mes")).toBe("2026-08");
  expect(params?.has("linea")).toBe(false);
  expect(screen.getByText("Periodo 2026-08")).toBeInTheDocument();
  expect(screen.queryByText("Cargo seleccionado l1")).not.toBeInTheDocument();
});
