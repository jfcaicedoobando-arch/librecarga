import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Plus } from "lucide-react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { Alert, AlertTitle } from "@/components/ui/alert";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSub,
  DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { DateTimePickerMx } from "@/components/ui/date-time-picker-mx";
import { MonthPickerMx } from "@/components/ui/month-picker-mx";
import { MonthPickerMxPanel } from "@/components/ui/month-picker-mx-panel";
import { DetalleActionBar } from "@/components/shared/DetalleActionBar";
import { EmailChipsField } from "@/components/shared/emails/EmailChipsField";
import { FormField } from "@/components/shared/FormField";
import { MoneyInput } from "@/components/shared/MoneyInput";
import { CommandDialog, CommandEmpty, CommandList } from "@/components/ui/command";

describe("Ronda 7 · primitivos UI, pickers y shared", () => {
  it("Input number bloquea wheel enfocado con preventDefault sin disparar blur ni focus", () => {
    const onBlur = vi.fn();
    const onFocus = vi.fn();
    const onWheel = vi.fn();
    let nodo: HTMLInputElement | null = null;
    render(
      <Input
        ref={(el) => { nodo = el; }}
        type="number"
        defaultValue="10"
        onFocus={onFocus}
        onBlur={onBlur}
        onWheel={onWheel}
      />,
    );
    expect(nodo).not.toBeNull();
    nodo!.focus();
    onFocus.mockClear();
    onBlur.mockClear();
    const ev = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -100 });
    nodo!.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(onBlur).not.toHaveBeenCalled();
    expect(onFocus).not.toHaveBeenCalled();
    expect(onWheel).toHaveBeenCalledTimes(1);
  });

  it("MoneyInput renderiza el aviso de tope fuera del div relativo de la moneda", () => {
    const { container } = render(
      <MoneyInput value={10} max={100} currency="MXN" onChange={vi.fn()} aria-label="Importe" />,
    );
    const input = screen.getByRole("textbox", { name: "Importe" });
    input.focus();
    fireEvent.keyPress(input, { key: "5", charCode: 53, keyCode: 53, which: 53 });
    fireEvent.change(input, { target: { value: "500" } });
    const aviso = screen.getByRole("status");
    const relativo = container.querySelector(".relative");
    expect(aviso).toHaveTextContent("Se ajustó al máximo permitido.");
    expect(relativo).not.toBeNull();
    expect(relativo!.contains(input)).toBe(true);
    expect(relativo!.contains(aviso)).toBe(false);
  });

  it("Alert asigna role por variante y AlertTitle usa párrafo en vez de h5", () => {
    render(
      <>
        <Alert variant="destructive"><AlertTitle>Error grave</AlertTitle></Alert>
        <Alert variant="warning"><AlertTitle>Cuidado</AlertTitle></Alert>
        <Alert variant="info"><AlertTitle>Nota</AlertTitle></Alert>
        <Alert variant="info" role="alert"><AlertTitle>Forzado</AlertTitle></Alert>
      </>,
    );
    expect(screen.getAllByRole("alert")).toHaveLength(3);
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(screen.getByText("Error grave").tagName).toBe("P");
  });

  it("pickers MX exponen aria-haspopup y aria-expanded sin ensuciar aria-describedby", () => {
    render(
      <>
        <DatePickerMx id="dp7" value="2026-10-13" onChange={vi.fn()} aria-label="Fecha" />
        <DateTimePickerMx
          id="dt7"
          value="2026-10-13T09:00"
          min="2026-10-13T08:30"
          max="2026-10-13T18:00"
          onChange={vi.fn()}
          aria-label="Fecha hora"
        />
        <MonthPickerMx id="mp7" value="2026-10" onChange={vi.fn()} aria-label="Periodo" />
      </>,
    );
    for (const label of ["Fecha", "Fecha hora", "Periodo"]) {
      const input = screen.getByRole("textbox", { name: label });
      expect(input).toHaveAttribute("aria-haspopup", "dialog");
      expect(input).toHaveAttribute("aria-expanded", "false");
      expect(input).not.toHaveAttribute("aria-describedby");
    }
  });

  it("DateTimePickerMxPopover aplica min/max de hora en día límite y muestra error dentro del popover", async () => {
    render(
      <DateTimePickerMx
        value="2026-10-13T09:00"
        min="2026-10-13T08:30"
        max="2026-10-13T18:00"
        onChange={vi.fn()}
        aria-label="Cita"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Abrir calendario" }));
    const timeInput = await screen.findByLabelText("Hora");
    expect(timeInput).toHaveAttribute("min", "08:30");
    expect(timeInput).toHaveAttribute("max", "18:00");
    fireEvent.change(timeInput, { target: { value: "07:00" } });
    await waitFor(() => {
      expect(screen.getAllByRole("alert").length).toBeGreaterThanOrEqual(1);
    });
  });

  it("MonthPickerMxPanel auto-enfoca el mes seleccionado y navega la grilla 3x4 con flechas", () => {
    render(<MonthPickerMxPanel value="2026-05" onSelect={vi.fn()} />);
    const may = screen.getByRole("button", { name: "May" });
    expect(may).toHaveFocus();
    fireEvent.keyDown(may, { key: "ArrowRight" });
    expect(screen.getByRole("button", { name: "Jun" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("button", { name: "Jun" }), { key: "ArrowDown" });
    expect(screen.getByRole("button", { name: "Sep" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("button", { name: "Sep" }), { key: "ArrowLeft" });
    expect(screen.getByRole("button", { name: "Ago" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("button", { name: "Ago" }), { key: "ArrowUp" });
    expect(may).toHaveFocus();
  });

  it("DetalleActionBar soporta primary.href y FormField soporta inputId sin clonar wrapper", () => {
    render(
      <MemoryRouter>
        <DetalleActionBar
          primary={{ id: "nuevo", label: "Abrir", icon: Plus, href: "/demo" }}
          secondary={[{ id: "save", label: "Guardando", icon: Plus, loading: true }]}
        />
        <FormField label="RFC" inputId="rfc-interno">
          <div className="relative">
            <input id="rfc-interno" />
          </div>
        </FormField>
        <EmailChipsField
          ariaLabel="Correos"
          chips={[{ email: "bad", tag: "inv", invalid: true }]}
          onAdd={vi.fn()}
          onRemove={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Abrir" })).toHaveAttribute("href", "/demo");
    expect(screen.getByLabelText("RFC").tagName).toBe("INPUT");
    expect(screen.getByRole("textbox", { name: "Correos" })).toBeInTheDocument();
    expect(screen.getByText("inv").className).toContain("text-destructive");
  });

  it("CommandDialog deriva la descripción de title y CommandEmpty fusiona className", () => {
    render(
      <CommandDialog open title="Buscar clientes">
        <CommandList><CommandEmpty className="custom-empty">Sin datos</CommandEmpty></CommandList>
      </CommandDialog>,
    );
    expect(screen.getByRole("dialog")).toHaveAccessibleDescription("Buscar clientes");
    expect(screen.getByText("Sin datos").className).toContain("custom-empty");
  });

  it("DropdownMenu frena la propagación de wheel en Content y SubContent", () => {
    const parentWheel = vi.fn();
    const contentWheel = vi.fn();
    const subWheel = vi.fn();
    render(
      <div onWheel={parentWheel}>
        <DropdownMenu open>
          <DropdownMenuTrigger>Menú</DropdownMenuTrigger>
          <DropdownMenuContent onWheel={contentWheel}>
            <DropdownMenuItem>Opción</DropdownMenuItem>
            <DropdownMenuSub open>
              <DropdownMenuSubTrigger>Más</DropdownMenuSubTrigger>
              <DropdownMenuSubContent onWheel={subWheel}>
                <DropdownMenuItem>Subopción</DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>,
    );
    fireEvent.wheel(screen.getByText("Opción"));
    fireEvent.wheel(screen.getByText("Subopción"));
    expect(contentWheel).toHaveBeenCalledTimes(1);
    expect(subWheel).toHaveBeenCalledTimes(1);
    expect(parentWheel).not.toHaveBeenCalled();
  });
});
