import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DatePickerMx } from "../date-picker-mx";

// Round 2: outer <Hint> was removed from <div role="group"> so keyboard-hint
// tooltips no longer block the input/modal. Only the calendar trigger button
// displays a viewport-bounded Hint tooltip.
describe("DatePickerMx · ayuda accesible en botón de calendario", () => {
  it("no abre tooltip bloqueante al enfocar el input y conserva el botón con ayuda", () => {
    const onChange = vi.fn();
    render(
      <div className="whitespace-nowrap">
        <DatePickerMx aria-label="Fecha" value="2026-10-13" onChange={onChange} />
      </div>,
    );
    const input = screen.getByRole("textbox", { name: "Fecha" });
    act(() => input.focus());
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    expect(input).toHaveValue("13/10/2026");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("limita y permite envolver la ayuda del botón de calendario", async () => {
    render(<DatePickerMx aria-label="Fecha" value="2026-10-13" onChange={vi.fn()} />);
    const trigger = screen.getByRole("button", { name: "Abrir calendario" });
    act(() => trigger.focus());
    const help = await screen.findByRole("tooltip", { name: "Abrir calendario (Alt + Flecha abajo)" });
    expect(help.closest("[data-side]")).toHaveClass(
      "max-w-[min(24rem,calc(100vw-2rem))]", "whitespace-normal", "[overflow-wrap:anywhere]",
    );
    fireEvent.keyDown(trigger, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });
});
