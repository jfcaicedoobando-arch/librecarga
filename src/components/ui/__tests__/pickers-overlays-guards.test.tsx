import { useState } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Calendar } from "@/components/ui/calendar";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { validarRangoIso } from "@/components/ui/date-picker-mx-rango";
import { DateTimePickerMx } from "@/components/ui/date-time-picker-mx";
import { MonthPickerMx } from "@/components/ui/month-picker-mx";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { MENSAJE_FECHA_INVALIDA } from "@/components/ui/picker-mx-shell";

describe("validarRangoIso", () => {
  it("diferencia entre rango completo, límite inferior y límite superior", () => {
    expect(validarRangoIso("2026-06-15", "2026-06-01", "2026-06-30")).toBeNull();
    expect(validarRangoIso("2026-05-31", "2026-06-01", "2026-06-30"))
      .toBe("La fecha debe estar entre el 01/06/2026 y el 30/06/2026.");
    expect(validarRangoIso("2026-05-31", "2026-06-01"))
      .toBe("La fecha debe ser igual o posterior al 01/06/2026.");
    expect(validarRangoIso("2026-07-01", undefined, "2026-06-30"))
      .toBe("La fecha debe ser igual o anterior al 30/06/2026.");
  });
});

describe("DatePickerMx · rango, onBlur y onInvalidChange", () => {
  it("distingue error de formato y error de rango y persiste tras onBlur con purga B-038", () => {
    const onInvalidChange = vi.fn();
    function Harness() {
      const [val, setVal] = useState("2026-06-15");
      return (
        <DatePickerMx
          id="f-pago"
          title="Fecha"
          aria-label="Fecha"
          value={val}
          min="2026-06-01"
          max="2026-06-30"
          onChange={setVal}
          onInvalidChange={onInvalidChange}
        />
      );
    }
    render(<Harness />);
    const input = screen.getByRole("textbox", { name: "Fecha" });

    // Error de formato sobre valor previo válido -> purga a "" pero conserva texto y alerta.
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "99/99/2026" } });
    fireEvent.blur(input);
    expect(input).toHaveValue("99/99/2026");
    expect(screen.getByRole("alert")).toHaveTextContent(MENSAJE_FECHA_INVALIDA);
    expect(onInvalidChange).toHaveBeenLastCalledWith(true);

    // Error de rango -> muestra límites exactos y persiste tras onBlur.
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "05/07/2026" } });
    fireEvent.blur(input);
    expect(input).toHaveValue("05/07/2026");
    expect(screen.getByRole("alert"))
      .toHaveTextContent("La fecha debe estar entre el 01/06/2026 y el 30/06/2026.");
    expect(onInvalidChange).toHaveBeenLastCalledWith(true);

    // Valor válido limpia error y notifica onInvalidChange(false).
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "20/06/2026" } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(onInvalidChange).toHaveBeenLastCalledWith(false);
  });

  it("revalida cuando min/max cambian dinámicamente sobre un valor existente", () => {
    const onInvalidChange = vi.fn();
    function Harness() {
      const [val, setVal] = useState("2026-06-15");
      const [min, setMin] = useState("2026-06-01");
      return (
        <>
          <button type="button" onClick={() => setMin("2026-06-20")}>Subir mínimo</button>
          <DatePickerMx
            aria-label="Corte"
            value={val}
            min={min}
            onChange={setVal}
            onInvalidChange={onInvalidChange}
          />
        </>
      );
    }
    render(<Harness />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Subir mínimo" }));
    expect(screen.getByRole("alert"))
      .toHaveTextContent("La fecha debe ser igual o posterior al 20/06/2026.");
    expect(onInvalidChange).toHaveBeenLastCalledWith(true);
  });
});

describe("Sheet · Escape guard con Popover abierto", () => {
  it("cierra sólo el Popover con Escape sin cerrar el Sheet contenedor", async () => {
    const onOpenChange = vi.fn();
    render(
      <Sheet open onOpenChange={onOpenChange}>
        <SheetContent>
          <SheetTitle>Filtros</SheetTitle>
          <SheetDescription>Panel de filtros</SheetDescription>
          <Popover>
            <PopoverTrigger asChild>
              <button type="button">Abrir filtro</button>
            </PopoverTrigger>
            <PopoverContent>
              <button type="button">Opción interna</button>
            </PopoverContent>
          </Popover>
        </SheetContent>
      </Sheet>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Abrir filtro" }));
    const option = await screen.findByRole("button", { name: "Opción interna" });
    fireEvent.keyDown(option, { key: "Escape" });

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Opción interna" })).not.toBeInTheDocument();
    });
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Filtros" })).toBeInTheDocument();
  });
});

describe("MonthPickerMx · disabled, placeholder y min/max", () => {
  it("usa MM/AAAA por defecto y bloquea teclado/popover cuando está deshabilitado", () => {
    const onChange = vi.fn();
    render(<MonthPickerMx value="2026-06" onChange={onChange} disabled title="Periodo" />);
    const input = screen.getByRole("textbox", { name: "Periodo" });
    expect(input).toHaveAttribute("placeholder", "MM/AAAA");
    fireEvent.keyDown(input, { key: "F4" });
    fireEvent.keyDown(input, { key: "ArrowDown", altKey: true });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("deshabilita meses fuera de [min, max]", async () => {
    const onChange = vi.fn();
    render(
      <MonthPickerMx value="2026-06" min="2026-04" max="2026-08" onChange={onChange} title="Periodo" />,
    );
    const input = screen.getByRole("textbox", { name: "Periodo" });
    fireEvent.keyDown(input, { key: "F4" });
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByRole("button", { name: "Mar" })).toBeDisabled();
    expect(dialog.getByRole("button", { name: "Abr" })).not.toBeDisabled();
    expect(dialog.getByRole("button", { name: "Ago" })).not.toBeDisabled();
    expect(dialog.getByRole("button", { name: "Sep" })).toBeDisabled();
    fireEvent.click(dialog.getByRole("button", { name: "Jul" }));
    expect(onChange).toHaveBeenCalledWith("2026-07");
  });
});

describe("DateTimePickerMx · hora pendiente y botón Listo", () => {
  it("preserva la hora elegida antes de seleccionar fecha y cierra con Listo", async () => {
    function Harness() {
      const [val, setVal] = useState("");
      return <DateTimePickerMx value={val} onChange={setVal} title="Cita" />;
    }
    render(<Harness />);
    const input = screen.getByRole("textbox", { name: "Cita" });
    act(() => input.focus());
    fireEvent.keyDown(input, { key: "F4" });
    const dialog = await screen.findByRole("dialog");
    const time = within(dialog).getByLabelText("Hora", { selector: "input" });
    fireEvent.change(time, { target: { value: "14:25" } });
    expect(input).toHaveValue("");

    const dayBtn = within(dialog).getAllByRole("button").find((b) => b.textContent?.trim() === "15");
    if (!dayBtn) throw new Error("No se encontró el día 15");
    fireEvent.click(dayBtn);
    expect((input as HTMLInputElement).value).toMatch(/14:25$/);

    fireEvent.click(within(dialog).getByRole("button", { name: "Listo" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(input).toHaveFocus();
  });
});

describe("Calendar · nav z-index y selects legibles", () => {
  it("expone relative en months, z-10/pointer-events en nav y bg-popover en dropdown", () => {
    const { container } = render(
      <Calendar mode="single" defaultMonth={new Date(2026, 9, 13)} captionLayout="dropdown" />,
    );
    const nav = screen.getByRole("navigation", { name: "Barra de navegación" });
    expect(nav.className).toContain("z-10");
    expect(nav.className).toContain("pointer-events-none");
    expect(nav.className).toContain("[&_button]:pointer-events-auto");
    expect(nav.parentElement?.className).toContain("relative");
    const select = container.querySelector("select");
    expect(select?.className).toContain("z-10");
    expect(select?.className).toContain("bg-popover");
    expect(select?.className).toContain("text-popover-foreground");
  });
});
