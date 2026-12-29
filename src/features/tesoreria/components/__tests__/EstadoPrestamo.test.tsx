import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { EstadoVinculoMovimiento } from "../EstadoVinculoMovimiento";

it("distingue el préstamo de los vínculos parciales y de otras líneas pendientes", () => {
  const movimiento = { estado_conciliacion: "Pendiente" };
  const { rerender } = render(<EstadoVinculoMovimiento pagos movimiento={movimiento}
    vinculo={{ estado: "vinculado", prestamo: "Préstamo recibido" }} />);
  expect(screen.getByText("Préstamo recibido · Vinculado al estado bancario")).toBeVisible();
  expect(screen.queryByText("Sin pago asociado")).toBeNull();
  rerender(<EstadoVinculoMovimiento pagos movimiento={movimiento} vinculo={{ estado: "parcial" }} />);
  expect(screen.getByText("Sin pago asociado")).toBeVisible();
  rerender(<EstadoVinculoMovimiento pagos movimiento={movimiento} vinculo={{ estado: "vinculado" }} />);
  expect(screen.getByText("Sin pago asociado")).toBeVisible();
});
