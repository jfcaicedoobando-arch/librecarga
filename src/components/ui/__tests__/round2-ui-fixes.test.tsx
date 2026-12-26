import { useState } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "../alert-dialog";
import { Calendar } from "../calendar";
import { Command, CommandList } from "../command";
import { DatePickerMx } from "../date-picker-mx";
import { validarRangoIso } from "../date-picker-mx-rango";
import { DateTimePickerMx } from "../date-time-picker-mx";
import { scrollableDialog } from "../dialog.tokens";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../dropdown-menu";
import { Hint } from "../hint";
import { MonthPickerMx } from "../month-picker-mx";
import { hasOpenInteractivePopper } from "../overlay-guards";
import { Popover, PopoverContent, PopoverTrigger } from "../popover";
import { RouteLoadingSkeleton } from "../RouteLoadingSkeleton";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "../sheet";

describe("Round 2 · overlays, guards y tokens", () => {
  it("hasOpenInteractivePopper ignora poppers cerrados y tooltips", () => {
    const closed = document.createElement("div");
    closed.setAttribute("data-radix-popper-content-wrapper", "");
    closed.innerHTML = '<div data-state="closed" role="dialog"></div>';
    document.body.appendChild(closed);
    expect(hasOpenInteractivePopper()).toBe(false);
    const open = document.createElement("div");
    open.setAttribute("data-radix-popper-content-wrapper", "");
    open.innerHTML = '<div data-state="open" role="dialog"></div>';
    document.body.appendChild(open);
    expect(hasOpenInteractivePopper()).toBe(true);
    closed.remove();
    open.remove();
  });

  it("AlertDialogContent bloquea Escape cuando hay un Popover abierto", async () => {
    const onOpenChange = vi.fn();
    render(
      <AlertDialog open onOpenChange={onOpenChange}>
        <AlertDialogContent>
          <AlertDialogTitle>Confirmar</AlertDialogTitle>
          <AlertDialogDescription>Detalle</AlertDialogDescription>
          <Popover>
            <PopoverTrigger asChild><button type="button">Abrir</button></PopoverTrigger>
            <PopoverContent><button type="button">Interno</button></PopoverContent>
          </Popover>
        </AlertDialogContent>
      </AlertDialog>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Abrir" }));
    const inner = await screen.findByRole("button", { name: "Interno" });
    fireEvent.keyDown(inner, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Interno" })).not.toBeInTheDocument());
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("Sheet top/bottom usa max-h-[90dvh] y botón cerrar active:scale-[0.97]", () => {
    render(
      <Sheet open>
        <SheetContent side="bottom">
          <SheetTitle>Panel</SheetTitle>
          <SheetDescription>Desc</SheetDescription>
        </SheetContent>
      </Sheet>,
    );
    expect(screen.getByRole("dialog")).toHaveClass("max-h-[90dvh]");
    expect(screen.getByRole("button", { name: "Cerrar" })).toHaveClass("active:scale-[0.97]");
  });

  it("CommandList, RouteLoadingSkeleton y scrollableDialog usan dvh/overscroll-contain", () => {
    const { container } = render(<><Command><CommandList /></Command><RouteLoadingSkeleton inline /></>);
    expect(container.querySelector("[cmdk-list]")).toHaveClass("max-h-[min(60dvh,26rem)]");
    expect(container.querySelector(".min-h-\\[50dvh\\]")).not.toBeNull();
    expect(scrollableDialog).toContain("overscroll-contain");
  });

  it("DropdownMenuContent detiene propagación de Escape", () => {
    const onParentEscape = vi.fn();
    render(
      <div onKeyDown={(e) => { if (e.key === "Escape") onParentEscape(); }}>
        <DropdownMenu open>
          <DropdownMenuTrigger asChild><button type="button">Menú</button></DropdownMenuTrigger>
          <DropdownMenuContent><DropdownMenuItem>Acción</DropdownMenuItem></DropdownMenuContent>
        </DropdownMenu>
      </div>,
    );
    fireEvent.keyDown(screen.getByRole("menuitem", { name: "Acción" }), { key: "Escape" });
    expect(onParentEscape).not.toHaveBeenCalled();
  });

  it("Hint suprime el tooltip sin setState en render", async () => {
    const { rerender } = render(<Hint label="Ayuda" suppressed={false}><button type="button">Btn</button></Hint>);
    act(() => screen.getByRole("button", { name: "Btn" }).focus());
    expect(await screen.findByRole("tooltip", { name: "Ayuda" })).toBeInTheDocument();
    rerender(<Hint label="Ayuda" suppressed><button type="button">Btn</button></Hint>);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("Popover difiere montaje cuando inicia abierto", async () => {
    render(
      <Popover defaultOpen>
        <PopoverTrigger asChild><button type="button">T</button></PopoverTrigger>
        <PopoverContent>Contenido</PopoverContent>
      </Popover>,
    );
    expect(await screen.findByText("Contenido")).toBeInTheDocument();
  });
});

describe("Round 2 · pickers MX y calendar", () => {
  it("validarRangoIso normaliza timestamps ISO con hora", () => {
    expect(validarRangoIso("2026-06-15T23:59:59Z", "2026-06-15T00:00:00Z", "2026-06-15T12:00:00Z")).toBeNull();
    expect(validarRangoIso("2026-06-14T23:59:59Z", "2026-06-15T00:00:00Z"))
      .toBe("La fecha debe ser igual o posterior al 15/06/2026.");
  });

  it("Calendar aplica padding anti-colisión, anchos fluidos y evita doble opacidad", () => {
    const { container } = render(
      <Calendar mode="single" defaultMonth={new Date(2026, 8, 15)} captionLayout="dropdown" disabled={new Date(2026, 8, 10)} />,
    );
    expect(container.querySelector("table")).not.toHaveClass("space-y-1");
    expect(container.querySelector(".capitalize")).not.toBeNull();
    const nav = screen.getByRole("navigation", { name: "Barra de navegación" });
    expect(nav.parentElement).toHaveClass("gap-4");
    expect(nav.parentElement).not.toHaveClass("space-y-4");
    const disabledBtn = screen.getByRole("button", { name: /10 de septiembre de 2026/ });
    expect(disabledBtn.closest("td")).not.toHaveClass("opacity-50");
  });

  it("MonthPickerMx valida pegado, disabled reset, aria props y type=button", async () => {
    const onInvalidChange = vi.fn();
    function Harness() {
      const [val, setVal] = useState("2026-06");
      const [disabled, setDisabled] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setDisabled(true)}>Bloquear</button>
          <MonthPickerMx
            aria-label="Periodo" aria-required value={val} min="2026-04" max="2026-08"
            calendarMin="2026-03" calendarMax="2026-09" disabled={disabled}
            onChange={setVal} onInvalidChange={onInvalidChange}
          />
        </>
      );
    }
    render(<Harness />);
    const input = screen.getByRole("textbox", { name: "Periodo" });
    expect(input).toHaveAttribute("aria-required", "true");
    fireEvent.paste(input, { clipboardData: { getData: () => "2026-99" } });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(onInvalidChange).toHaveBeenLastCalledWith(true);
    fireEvent.paste(input, { clipboardData: { getData: () => "1899-01" } });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "F4" });
    const dialog = within(await screen.findByRole("dialog"));
    for (const btn of dialog.getAllByRole("button")) expect(btn).toHaveAttribute("type", "button");
    fireEvent.click(screen.getByRole("button", { name: "Bloquear" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("DateTimePickerMx preserva fecha al re-clicar día, no resetea hora vacía y respeta readOnly", async () => {
    const onChange = vi.fn();
    function Harness() {
      const [val, setVal] = useState("2026-10-13T17:30");
      return <DateTimePickerMx value={val} allowClear={false} min="2026-10-10" max="2026-10-20"
        onChange={(v) => { setVal(v); onChange(v); }} />;
    }
    render(<Harness />);
    expect(screen.queryByRole("button", { name: "Limpiar fecha" })).not.toBeInTheDocument();
    const input = screen.getByRole("textbox");
    fireEvent.keyDown(input, { key: "F4" });
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.click(dialog.getByRole("button", { name: /13 de octubre de 2026/ }));
    expect(input).toHaveValue("13/10/2026 17:30");
    const time = dialog.getByLabelText("Hora", { selector: "input" });
    fireEvent.change(time, { target: { value: "" } });
    expect(time).toHaveValue("");
    expect(onChange).not.toHaveBeenCalledWith("2026-10-13T09:00");
    fireEvent.click(dialog.getByRole("button", { name: "Listo" }));
    fireEvent.paste(input, { clipboardData: { getData: () => "2026-10-25 10:00" } });
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("DatePickerMx honra aria-invalid explícito y readOnly bloquea DateTimePickerMx", () => {
    render(
      <>
        <DatePickerMx aria-label="F" aria-invalid value="2026-10-13" onChange={vi.fn()} />
        <DateTimePickerMx aria-label="FH" readOnly value="2026-10-13T10:00" onChange={vi.fn()} />
      </>,
    );
    expect(screen.getByRole("textbox", { name: "F" })).toHaveAttribute("aria-invalid", "true");
    fireEvent.keyDown(screen.getByRole("textbox", { name: "FH" }), { key: "F4" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
