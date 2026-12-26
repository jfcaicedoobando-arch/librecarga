/** @vitest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ConceptoNavieraSelect } from "../ConceptoNavieraSelect";

describe("ConceptoNavieraSelect", () => {
  it("vincula la etiqueta con el selector y permite agregar un nuevo concepto", () => {
    const onChange = vi.fn();
    render(<ConceptoNavieraSelect value="" onChange={onChange} />);

    const trigger = screen.getByLabelText("Concepto");
    expect(trigger).toHaveAttribute("id");

    const input = screen.getByRole("textbox", { name: "Nuevo concepto" });
    fireEvent.change(input, { target: { value: "Maniobra" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar" }));

    expect(onChange).toHaveBeenCalledWith("Maniobra");
    expect(input).toHaveValue("");
  });
});
