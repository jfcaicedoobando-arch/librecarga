import { useState } from "react";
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

  it("HallazgosFiltrosFechas aplica min/max reales y marca aria-invalid fuera de rango", () => {
    function Harness() {
      const [etaDesde, setEtaDesde] = useState<Date | undefined>(new Date(2026, 9, 5));
      const [etaHasta, setEtaHasta] = useState<Date | undefined>(new Date(2026, 9, 10));
      return (
        <HallazgosFiltrosFechas
          etaDesde={etaDesde}
          etaHasta={etaHasta}
          setEtaDesde={setEtaDesde}
          setEtaHasta={setEtaHasta}
        />
      );
    }
    render(<Harness />);

    const desde = screen.getByRole("textbox", { name: "ETA desde" });
    desde.focus();
    fireEvent.change(desde, { target: { value: "15/10/2026" } });
    expect(desde).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(desde, { target: { value: "05/10/2026" } });
    fireEvent.blur(desde);
    expect(desde).not.toHaveAttribute("aria-invalid", "true");

    const hasta = screen.getByRole("textbox", { name: "ETA hasta" });
    hasta.focus();
    fireEvent.change(hasta, { target: { value: "01/10/2026" } });
    expect(hasta).toHaveAttribute("aria-invalid", "true");
  });
});
