import { render, screen } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { emptyPorRegla } from "../../domain/ejecutivoAgregados";
import { EjecutivoPorReglaGrid } from "../ejecutivo/EjecutivoPorReglaGrid";
import { HallazgosFiltrosSelects } from "../HallazgosFiltros.parts";

it("muestra el conteo de la regla y conserva la selección del filtro", () => {
  const porRegla = { ...emptyPorRegla(), docs_faltantes: 8 };
  render(<>
    <EjecutivoPorReglaGrid porRegla={porRegla} />
    <HallazgosFiltrosSelects filtroRegla="docs_faltantes" filtroSev="todas" filtroCliente="todos"
      filtroRevision="todos" filtroResponsable="todos" clientes={[]} setFiltroRegla={vi.fn()}
      setFiltroSev={vi.fn()} setFiltroCliente={vi.fn()} setFiltroRevision={vi.fn()} setFiltroResponsable={vi.fn()} />
  </>);
  expect(screen.getByText("8")).toBeVisible();
  expect(screen.getByRole("combobox", { name: "Filtrar por regla" })).toHaveTextContent(/faltante/i);
});
