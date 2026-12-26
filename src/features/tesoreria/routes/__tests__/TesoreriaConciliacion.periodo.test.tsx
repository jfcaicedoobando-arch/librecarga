import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { expect, it, vi } from "vitest";
import TesoreriaConciliacion from "../TesoreriaConciliacion";
import type { ConciliacionCuenta } from "../_sections/ConciliacionCuenta";

vi.mock("../_sections/ConciliacionCuenta", () => ({
  ConciliacionCuenta({ cambiarPeriodo, periodo, linea }: Parameters<typeof ConciliacionCuenta>[0]) {
    return (
      <>
        <p>Periodo {periodo}</p>
        {linea && <p>Cargo seleccionado {linea}</p>}
        <button onClick={() => cambiarPeriodo?.("2026-08")}>Consultar agosto</button>
      </>
    );
  },
}));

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
