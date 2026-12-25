import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import type { ComisionDevengada } from "@/features/comisiones/services";
import { useComisionesDevengadas } from "@/features/comisiones/hooks";
import Comisiones from "../Comisiones";

const { rows, indicadores } = vi.hoisted(() => ({
  rows: [] as ComisionDevengada[], indicadores: { error: false, refetch: vi.fn() },
}));
vi.mock("@/features/comisiones/hooks", () => ({
  useUsuariosVendedores: () => ({ data: [{ id: "u1", nombre: "Ana" }] }),
  useComisionesDevengadas: vi.fn(() => ({
    data: rows, isLoading: false, isError: false, refetch: vi.fn(),
    kpis: undefined, kpisLoading: false, kpisError: indicadores.error, refetchKpis: indicadores.refetch,
  })),
}));
vi.mock("@/features/comisiones/hooks/useVendedorasEmailWarning", () => ({ useVendedorasEmailWarning: vi.fn() }));
vi.mock("@/features/comisiones/components/AlertaComisionesPendientes", () => ({ AlertaComisionesPendientes: () => null }));
vi.mock("@/features/comisiones/components/TabLiquidaciones", () => ({
  TabLiquidaciones: ({ origen }: { origen: string }) => <p>{origen || "Todas las liquidaciones"}</p>,
}));
vi.mock("@/features/comisiones/components/TabVendedorasConfig", () => ({ TabVendedorasConfig: () => null }));

function mostrar(params = "?q=A2", errorIndicadores = false) {
  indicadores.error = errorIndicadores;
  const base: ComisionDevengada = {
    id: "c1", organization_id: "org", pago_factura_id: "p1", embarque_id: null, factura_id: "f2",
    vendedora_id: null, vendedora_nombre: null, factura_numero: "A2", cliente_nombre: "Aceros", expediente: null,
    monto_cobrado_mxn: 116, utilidad_prorrateada_mxn: 0, porcentaje_aplicado: 0, comision_mxn: 0,
    estado: "Devengada", liquidacion_id: null, nota: "Sin embarque asociado", created_at: "2026-10-03T12:00:00Z",
  };
  rows.splice(0, rows.length, base, { ...base, id: "c2", pago_factura_id: "p2" }, {
    ...base, id: "c3", factura_id: "f3", factura_numero: "A3",
  });
  return render(
    <NuqsTestingAdapter searchParams={params} hasMemory>
      <MemoryRouter initialEntries={["/comisiones" + params]}>
        <Routes>
          <Route path="/comisiones" element={<Comisiones />} />
          <Route path="/facturacion/f2" element={<p>Detalle factura A2</p>} />
        </Routes>
      </MemoryRouter>
    </NuqsTestingAdapter>,
  );
}

describe("82: factura identificable y navegable en Comisiones", () => {
  it("consulta la vendedora, el estado compuesto y el periodo indicados en el enlace", async () => {
    mostrar("?v=u1&estado=Por%20recuperar&m=2026-10");
    expect(useComisionesDevengadas).toHaveBeenLastCalledWith({
      vendedora_id: "u1", estado: "Por recuperar", periodo: "2026-10",
    });
    for (const filtro of ["Vendedora: Ana", "Estado: Por recuperar", "Periodo: 2026-10"]) {
      const quitar = screen.getByRole("button", { name: "Quitar " + filtro });
      fireEvent.click(quitar);
      await waitFor(() => expect(quitar).not.toBeInTheDocument());
    }
    expect(useComisionesDevengadas).toHaveBeenLastCalledWith({
      vendedora_id: "todas", estado: "todos", periodo: undefined,
    });
  });

  it("permite reintentar indicadores sin perder los cobros filtrados", () => {
    mostrar("?v=u1&origen=c2", true);
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(indicadores.refetch).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole("link", { name: "Abrir factura A2" })).toHaveLength(1);
    expect(useComisionesDevengadas).toHaveBeenLastCalledWith({
      vendedora_id: "u1", estado: "todos", periodo: undefined,
    });
  });

  it("descarta un estado desconocido sin enviar filtros de vendedora ni mes", () => {
    mostrar("?estado=Pendiente");
    expect(useComisionesDevengadas).toHaveBeenLastCalledWith({
      vendedora_id: "todas", estado: "todos", periodo: undefined,
    });
  });

  it.each(["Quitar Comisión de origen", "Limpiar todo"])("regresa al resto de cobros con %s", async (name) => {
    mostrar(name === "Limpiar todo" ? "?origen=c2&q=A2" : "?origen=c2");
    expect(screen.queryByText("A3")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name }));
    await waitFor(() => expect(screen.getAllByRole("link", { name: "Abrir factura A2" })).toHaveLength(2));
    expect(screen.queryByRole("button", { name: "Quitar Comisión de origen" })).not.toBeInTheDocument();
  });

  it("abre una liquidación de origen y permite regresar al listado completo", async () => {
    mostrar("?tab=liquidaciones&liquidacion=liquidacion-27");
    expect(screen.getByText("liquidacion-27")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Ver todas las liquidaciones" }));
    await waitFor(() => expect(screen.getByText("Todas las liquidaciones")).toBeVisible());
    expect(screen.queryByText("liquidacion-27")).not.toBeInTheDocument();
  });

  it("abre la comisión referenciada sin mezclar otros cobros de la misma factura", () => {
    mostrar("?origen=c2");
    expect(screen.getAllByRole("link", { name: "Abrir factura A2" })).toHaveLength(1);
    expect(screen.queryByText("A3")).not.toBeInTheDocument();
  });
  it("muestra los dos cobros de A2 con encabezado y folio sin clases que los oculten", () => {
    mostrar();
    const header = screen.getByRole("columnheader", { name: "Factura" });
    expect(header.className).not.toMatch(/\bhidden\b/);
    expect(screen.queryByText("A3")).not.toBeInTheDocument();
    const links = screen.getAllByRole("link", { name: "Abrir factura A2" });
    expect(links).toHaveLength(2);
    for (const link of links) {
      const fila = link.closest("tr")!;
      const invoice = within(fila).getByText("A2").closest("td")!;
      expect(invoice.className).not.toMatch(/\bhidden\b/);
      expect(within(fila).getByText("MXN 116.00")).toBeVisible();
      expect(within(fila).getAllByText("No calculada")).toHaveLength(2);
      expect(within(fila).getAllByText("Sin embarque asociado").length).toBeGreaterThan(0);
    }
  });

  it.each(["click", "keyboard"])("abre la factura desde el cobro por %s", (interaction) => {
    mostrar();
    const link = screen.getAllByRole("link", { name: "Abrir factura A2" })[0];
    if (interaction === "click") fireEvent.click(link);
    else fireEvent.keyDown(link, { key: "Enter" });
    expect(screen.getByText("Detalle factura A2")).toBeVisible();
  });
});
