import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CxpPorCapturarToolbar } from "../CxpPorCapturarToolbar";

describe("CxpPorCapturarToolbar", () => {
  it("CxpPorCapturarToolbar asegura targets táctiles móviles de 44px en los botones de orden y limpiar filtros", () => {
    const toggleDireccion = vi.fn();
    const reset = vi.fn();
    render(
      <CxpPorCapturarToolbar
        state={{
          query: "ELIMP",
          estatus: "todos",
          antiguedad: "todos",
          ordenarPor: "antiguedad",
          direccion: "asc",
        }}
        set={vi.fn()}
        toggleDireccion={toggleDireccion}
        reset={reset}
        isFiltered
        totalFiltradas={1}
        totalGlobal={4}
      />,
    );

    const sortBtn = screen.getByRole("button", { name: "Orden ascendente" });
    expect(sortBtn).toHaveClass("min-h-11", "min-w-11", "md:h-9", "md:min-h-0", "md:min-w-0");
    fireEvent.click(sortBtn);
    expect(toggleDireccion).toHaveBeenCalledOnce();

    const clearBtn = screen.getByRole("button", { name: "Limpiar filtros" });
    expect(clearBtn).toHaveClass("min-h-11", "min-w-11", "md:h-7", "md:min-h-0", "md:min-w-0");
    fireEvent.click(clearBtn);
    expect(reset).toHaveBeenCalledOnce();
  });
});
