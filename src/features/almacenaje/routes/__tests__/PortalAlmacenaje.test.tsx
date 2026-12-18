import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { expect, it, vi } from "vitest";
import { createWrapper } from "@/test/utils/queryWrapper";
import PortalAlmacenajes from "../PortalAlmacenajes";
import PortalAlmacenajeDetalle from "../PortalAlmacenajeDetalle";

const listar = vi.hoisted(() => vi.fn());
vi.mock("../../services/portal", () => ({ fetchPortalAlmacenajes: listar }));

it("muestra el encabezado del portal y explica la ausencia de servicios", async () => {
  listar.mockResolvedValue([]);
  render(<MemoryRouter><PortalAlmacenajes /></MemoryRouter>, { wrapper: createWrapper() });
  expect(await screen.findByRole("heading", { name: "Mi almacenaje", level: 1 })).toBeVisible();
  expect(screen.getByText("Sin servicios de almacenaje")).toBeVisible();
});

it("la ficha sin salidas explica el estado y bloquea la solicitud hasta confirmar el ingreso", async () => {
  listar.mockResolvedValue([{ id: "s1", expediente: "EXP-1", estado: "Pendiente", salida: null, ventas: [] }]);
  render(
    <MemoryRouter initialEntries={["/portal/almacenaje/s1"]}>
      <Routes><Route path="/portal/almacenaje/:id" element={<PortalAlmacenajeDetalle />} /></Routes>
    </MemoryRouter>, { wrapper: createWrapper() },
  );
  expect(await screen.findByText("Aún no solicitas una salida.")).toBeVisible();
  expect(listar).toHaveBeenCalledWith("s1");
  expect(screen.getByRole("button", { name: "Disponible al confirmar el ingreso" })).toBeDisabled();
});
