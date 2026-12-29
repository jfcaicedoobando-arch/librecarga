import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import type { Linea } from "../../domain/evidencia";
import { BandejaEvidencia } from "../BandejaEvidencia";
import { useNavegacionBancaria } from "../../hooks/useNavegacionBancaria";
import { useState } from "react";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/services/conciliacion2027", () => ({ clienteConciliacion: () => ({ rpc }) }));

const orden = (referencia: string, importe: number, concepto = "Orden de pago"): Linea => ({
  id: referencia, referencia, importe, concepto, fecha: "2026-08-21",
  archivo: "agosto.pdf", saldo: null, ocurrencia: 1, revision: null, vinculos: [],
});
const primera = orden("REF-A", -60435, "Giro internacional");
const segunda = orden("REF-B", -40629);
async function mostrar(filas: Linea[], exactas: Linea[] = []) {
  const movimientos = exactas.map(({ concepto, referencia, fecha, importe }) => ({
    id: "mov-" + referencia, concepto, referencia, fecha, importe, aplicado: 0, version: "v1",
  }));
  rpc.mockReset().mockResolvedValue({ data: { filas, moneda: "USD", cierre: null, movimientos } });
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <BandejaEvidencia cuenta="cuenta" periodo="2026-08" />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  const campo = await screen.findByRole("searchbox", { name: "Buscar en el estado bancario" });
  return (value: string) => fireEvent.change(campo, { target: { value } });
}

it("busca en todas las páginas por referencia, concepto e importe y conserva el total del mes", async () => {
  const otras = Array.from({ length: 50 }, (_, i) => orden("Otra-" + i, -10));
  const buscar = await mostrar([...otras, primera, segunda]);
  expect(screen.queryByText(primera.referencia)).toBeNull();
  buscar("ref-a");
  expect(screen.getByText(primera.referencia)).toBeVisible();
  buscar("40,629.00");
  expect(screen.getByText(segunda.referencia)).toBeVisible();
  expect(screen.queryByText(primera.referencia)).toBeNull();
  buscar("60435");
  expect(screen.getByText(primera.referencia)).toBeVisible();
  buscar("INTERNACIONAL");
  expect(screen.getByText(primera.referencia)).toBeVisible();
  expect(screen.getByText("1 línea · USD")).toBeVisible();
  expect(screen.getByText("Por aplicar al PDF del mes · 52 de 52")).toBeVisible();
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("combina estado y texto, descarta la selección anterior y no confirma renglones ocultos", async () => {
  const buscar = await mostrar([primera, segunda, orden("REF-C", -92)], [primera, segunda]);
  fireEvent.click(screen.getByRole("button", { name: "Seleccionar exactas" }));
  expect(screen.getByRole("button", { name: "Confirmar selección (2)" })).toBeEnabled();
  buscar("ref-b");
  expect(screen.getByRole("button", { name: "Confirmar selección (0)" })).toBeDisabled();
  expect(screen.getByLabelText("Incluir REF-B")).not.toBeChecked();
  fireEvent.keyDown(screen.getByLabelText("Estado"), { key: "ArrowDown" });
  fireEvent.keyDown(await screen.findByRole("option", { name: "Pendiente" }), { key: "Enter" });
  expect(screen.getByText("Sin líneas con este filtro.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Limpiar filtro" }));
  expect(screen.getByRole("searchbox")).toHaveValue("");
  expect(screen.getByLabelText("Incluir REF-A")).not.toBeChecked();
  expect(screen.getByText("3 líneas · USD")).toBeVisible();
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("oculta el detalle de otra línea durante la búsqueda sin perder la nota al volver", async () => {
  const buscar = await mostrar([primera, segunda]);
  buscar("ref-a");
  fireEvent.click(screen.getByRole("button", { name: "Detalle del 21/08/2026 · REF-A" }));
  const nota = screen.getByLabelText(/Justificación, orden/);
  fireEvent.change(nota, { target: { value: "Pendiente de cotejar" } });
  buscar("ref-b");
  expect(nota).not.toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Mostrar línea" }));
  expect(nota).toBeVisible();
  expect(nota).toHaveValue("Pendiente de cotejar");
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("recupera el foco tras recomponer la tabla sin quitarlo si el usuario ya se movió", async () => {
  await mostrar([primera, segunda]);
  const abrir = () => screen.getByRole("button", { name: /Detalle del .*REF-A$/ });
  const cerrar = () => fireEvent.click(screen.getByRole("button", { name: /Cerrar detalle/ }));
  fireEvent.click(abrir());
  cerrar();
  expect(abrir()).toHaveFocus();
  const boton = abrir();
  const nuevo = boton.cloneNode(true);
  boton.replaceWith(nuevo);
  await waitFor(() => expect(nuevo).toHaveFocus());
  const buscar = screen.getByRole("searchbox");
  buscar.focus();
  nuevo.parentNode?.replaceChild(boton, nuevo);
  await Promise.resolve();
  expect(buscar).toHaveFocus();
});

function Ruta() {
  const [seleccion, cambiar] = useState("REF-57");
  const navegacion = useNavegacionBancaria("cuenta", "2026-08", seleccion, cambiar);
  return <>
    {navegacion.guardDialog}
    <BandejaEvidencia cuenta="cuenta" periodo="2026-08" linea={seleccion} navegacion={navegacion} />
  </>;
}

it("abre la línea 57 en la segunda página y protege el borrador antes de volver al renglón", async () => {
  const filas = Array.from({ length: 60 }, (_, i) => orden("REF-" + (i + 1), -10));
  rpc.mockReset().mockResolvedValue({ data: { filas, moneda: "USD", cierre: null, movimientos: [] } });
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><Ruta /></QueryClientProvider></MemoryRouter>);
  const seleccionada = await screen.findByRole("button", { name: /Detalle del .*REF-57$/ });
  expect(seleccionada).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText("Página 2 de 2")).toBeVisible();
  fireEvent.change(screen.getByLabelText(/Justificación, orden/), { target: { value: "Borrador" } });
  fireEvent.click(screen.getByRole("button", { name: /Cerrar detalle/ }));
  fireEvent.click(screen.getByRole("button", { name: "Seguir capturando" }));
  expect(screen.getByLabelText(/Justificación, orden/)).toHaveValue("Borrador");
  fireEvent.click(screen.getByRole("button", { name: /Cerrar detalle/ }));
  fireEvent.click(screen.getByRole("button", { name: "Salir sin guardar" }));
  await waitFor(() => expect(document.getElementById(seleccionada.id)).toHaveFocus());
  expect(screen.getByText("Página 2 de 2")).toBeVisible();
  expect(rpc).toHaveBeenCalledTimes(1);
});
