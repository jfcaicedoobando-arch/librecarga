import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PeriodoFiscalSelector } from "../PeriodoFiscalSelector";

it("reconoce el ejercicio sólo si coinciden ambos límites de emisión", () => {
  const anio = new Date().getFullYear();
  const props = { desdeIso: anio + "-01-01", onChange: vi.fn() };
  const { rerender } = render(<PeriodoFiscalSelector {...props} hastaIso={anio + "-12-31"} />);
  const selector = screen.getByRole("combobox");
  expect(selector).toHaveTextContent("Ejercicio en curso");
  rerender(<PeriodoFiscalSelector {...props} hastaIso={anio + "-12-30"} />);
  expect(selector).toHaveTextContent("Personalizado");
  expect(props.onChange).not.toHaveBeenCalled();
});
