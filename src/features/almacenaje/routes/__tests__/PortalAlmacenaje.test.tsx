import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { expect, it, vi } from "vitest";
import { createWrapper } from "@/test/utils/queryWrapper";
import { hoyMx } from "@/lib/date/mx";
import PortalAlmacenajes from "../PortalAlmacenajes";
import PortalAlmacenajeDetalle from "../PortalAlmacenajeDetalle";

const { listar, solicitarSalida } = vi.hoisted(() => ({
  listar: vi.fn(),
  solicitarSalida: vi.fn(),
}));
vi.mock("../../services/portal", () => ({
  fetchPortalAlmacenajes: listar,
  solicitarSalidaAlmacenaje: solicitarSalida,
}));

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

it("permite elegir la fecha deseada y enviar la solicitud de salida", async () => {
  const hoy = hoyMx();
  const [y, m, d] = hoy.split("-").map(Number);
  const manana = new Date(y, m - 1, d + 1);
  const pad = (n: number) => String(n).padStart(2, "0");
  const mananaMx = `${pad(manana.getDate())}/${pad(manana.getMonth() + 1)}/${manana.getFullYear()}`;
  const mananaIso = `${manana.getFullYear()}-${pad(manana.getMonth() + 1)}-${pad(manana.getDate())}`;
  solicitarSalida.mockResolvedValue(undefined);
  listar.mockResolvedValue([{
    id: "s2",
    embarque_id: "e2",
    expediente: "EXP-2",
    estado: "En almacén",
    fecha_ingreso_real: hoy,
    fecha_salida_real: null,
    salida: null,
    ventas: [{ descripcion: "Almacenaje diario", cantidad: 2, precio_unitario: 500, total: 1000, moneda: "MXN" }],
  }]);
  render(
    <MemoryRouter initialEntries={["/portal/almacenaje/s2"]}>
      <Routes><Route path="/portal/almacenaje/:id" element={<PortalAlmacenajeDetalle />} /></Routes>
    </MemoryRouter>, { wrapper: createWrapper() },
  );
  const dateInput = await screen.findByLabelText("Fecha deseada");
  expect(screen.getByText(/Almacenaje diario/)).toBeVisible();
  fireEvent.focus(dateInput);
  fireEvent.change(dateInput, { target: { value: mananaMx } });
  fireEvent.blur(dateInput);
  fireEvent.change(screen.getByLabelText("Comentario para operaciones"), { target: { value: "Recolección matutina" } });
  fireEvent.click(screen.getByRole("button", { name: "Enviar solicitud de salida" }));
  await waitFor(() => expect(solicitarSalida).toHaveBeenCalledWith(expect.objectContaining({
    servicioId: "s2",
    fecha: mananaIso,
    comentario: "Recolección matutina",
  })));
});

it("PortalAlmacenajes muestra servicios con font-mono y permite reintentar ante error", async () => {
  listar.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce([{
    id: "s3",
    expediente: "EXP-300",
    almacen: "Almacén Central",
    estado: "En almacén",
    descripcion_mercancia: "Tarimas",
    fecha_ingreso_real: "2026-10-10",
    fecha_salida_real: null,
  }]);
  render(<MemoryRouter><PortalAlmacenajes /></MemoryRouter>, { wrapper: createWrapper() });
  fireEvent.click(await screen.findByRole("button", { name: "Reintentar" }));
  expect(await screen.findByText("EXP-300")).toHaveClass("font-mono");
});
