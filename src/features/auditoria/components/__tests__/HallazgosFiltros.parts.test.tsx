import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HallazgosFiltrosFechas } from "../HallazgosFiltros.parts";

describe("HallazgosFiltrosFechas", () => {
  it("convierte fechas capturadas a Date local y limpia al borrar", () => {
    const setEtaDesde = vi.fn();
    const setEtaHasta = vi.fn();
    render(
      <HallazgosFiltrosFechas
        etaDesde={new Date(2026, 9, 1)}
        etaHasta={new Date(2026, 9, 10)}
        setEtaDesde={setEtaDesde}
        setEtaHasta={setEtaHasta}
      />,
    );

    const desde = screen.getByRole("textbox", { name: "ETA desde" });
    fireEvent.change(desde, { target: { value: "05/10/2026" } });
    fireEvent.blur(desde);
    expect(setEtaDesde).toHaveBeenLastCalledWith(new Date(2026, 9, 5));

    fireEvent.change(desde, { target: { value: "" } });
    fireEvent.blur(desde);
    expect(setEtaDesde).toHaveBeenLastCalledWith(undefined);

    const hasta = screen.getByRole("textbox", { name: "ETA hasta" });
    fireEvent.change(hasta, { target: { value: "20/10/2026" } });
    fireEvent.blur(hasta);
    expect(setEtaHasta).toHaveBeenLastCalledWith(new Date(2026, 9, 20));

    fireEvent.change(hasta, { target: { value: "" } });
    fireEvent.blur(hasta);
    expect(setEtaHasta).toHaveBeenLastCalledWith(undefined);
  });
});
