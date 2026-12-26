import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DatePickerMx } from "../date-picker-mx";
import { DateTimePickerMx } from "../date-time-picker-mx";
import { MonthPickerMx } from "../month-picker-mx";
import { TooltipProvider } from "../tooltip";

describe("Round 5 · retorno de foco al input tras cerrar popover con Escape", () => {
  it("DatePickerMx devuelve el foco al input al cerrar con Escape", async () => {
    render(
      <TooltipProvider>
        <DatePickerMx aria-label="Fecha" value="2026-10-13" onChange={vi.fn()} />
      </TooltipProvider>,
    );
    const input = screen.getByRole("textbox", { name: "Fecha" });
    input.focus();
    fireEvent.keyDown(input, { key: "F4" });
    const dialog = await screen.findByRole("dialog");
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(input).toHaveFocus());
  });

  it("DateTimePickerMx devuelve el foco al input al cerrar con Escape", async () => {
    render(
      <TooltipProvider>
        <DateTimePickerMx aria-label="Cita" value="2026-10-13T12:00" onChange={vi.fn()} />
      </TooltipProvider>,
    );
    const input = screen.getByRole("textbox", { name: "Cita" });
    input.focus();
    fireEvent.keyDown(input, { key: "F4" });
    const dialog = await screen.findByRole("dialog");
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(input).toHaveFocus());
  });

  it("MonthPickerMx devuelve el foco al input al cerrar con Escape", async () => {
    render(
      <TooltipProvider>
        <MonthPickerMx aria-label="Periodo" value="2026-10" onChange={vi.fn()} />
      </TooltipProvider>,
    );
    const input = screen.getByRole("textbox", { name: "Periodo" });
    input.focus();
    fireEvent.keyDown(input, { key: "F4" });
    const dialog = await screen.findByRole("dialog");
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(input).toHaveFocus());
  });
});
