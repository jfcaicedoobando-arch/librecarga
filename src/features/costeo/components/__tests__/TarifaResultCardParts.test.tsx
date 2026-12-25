import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { EtiquetasList } from "../TarifaResultCardParts";

describe("EtiquetasList", () => {
  it("renderiza una insignia por cada etiqueta", () => {
    render(<EtiquetasList etiquetas={["Más rápida", "Menor costo"]} />);
    expect(screen.getByText("Más rápida")).toBeInTheDocument();
    expect(screen.getByText("Menor costo")).toBeInTheDocument();
  });

  it("no renderiza nada cuando la lista está vacía", () => {
    const { container } = render(<EtiquetasList etiquetas={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
