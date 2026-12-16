import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MoneyCell } from "../MoneyCell";

describe("MoneyCell", () => {
  it("limita el importe a un renglón por defecto y permite mostrarlo completo en tarjetas móviles", () => {
    const props = { label: "Saldo", value: "$123,456,789.01" };
    const { rerender } = render(<MoneyCell {...props} />);
    expect(screen.getByText(props.value)).toHaveClass("overflow-hidden", "text-ellipsis", "whitespace-nowrap");

    rerender(<MoneyCell {...props} valueClassName="overflow-visible text-clip whitespace-normal break-words" />);
    const importe = screen.getByText(props.value);
    expect(importe).toHaveClass("overflow-visible", "text-clip", "whitespace-normal", "break-words");
    for (const clase of ["truncate", "overflow-hidden", "text-ellipsis", "whitespace-nowrap"]) {
      expect(importe).not.toHaveClass(clase);
    }
    expect(screen.getByText(props.label)).toHaveClass("truncate");
  });
});
