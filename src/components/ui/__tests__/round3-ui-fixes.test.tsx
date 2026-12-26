import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { Ship } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import EmptyState from "@/components/empty/EmptyState";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { FaltantesHint } from "@/components/shared/FaltantesHint";
import { Button } from "../button";
import { Calendar } from "../calendar";
import { DateTimePickerMx } from "../date-time-picker-mx";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../dialog";
import { Hint } from "../hint";
import { MonthPickerMx } from "../month-picker-mx";
import { TooltipProvider } from "../tooltip";

describe("Round 3 · Calendar y DialogHeader", () => {
  it("Calendar usa DAY_WIDTH 90vw y hover muted en navegación y días", () => {
    render(<Calendar mode="single" defaultMonth={new Date(2026, 9, 13)} />);
    const day = screen.getByRole("button", { name: /13 de octubre de 2026/ });
    expect(day.className).toContain("w-[min(2.75rem,calc((90vw-2rem)/7))]");
    expect(day.className).toContain("hover:bg-muted");
    expect(day.className).toContain("hover:text-foreground");
    expect(day.className).not.toContain("[@media(hover:hover)_and_(pointer:fine)]");
    for (const navLabel of ["Ir al mes anterior", "Ir al mes siguiente"]) {
      const btn = screen.getByRole("button", { name: navLabel });
      expect(btn.className).toContain("hover:bg-muted");
      expect(btn.className).toContain("hover:text-foreground");
      expect(btn.className).toContain("hover:border-input");
      expect(btn.className).not.toContain("[@media(hover:hover)_and_(pointer:fine)]");
    }
  });

  it("DialogHeader aplica pr-14 sm:pr-20 tras px-6 y preserva pr-20 explícito", () => {
    const { rerender } = render(
      <Dialog open>
        <DialogContent>
          <DialogHeader data-testid="hdr" className="pr-20">
            <DialogTitle>Título</DialogTitle>
            <DialogDescription>Descripción</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>,
    );
    expect(screen.getByTestId("hdr")).toHaveClass("pr-20");
    expect(screen.getByTestId("hdr")).not.toHaveClass("pr-14");

    rerender(
      <Dialog open>
        <DialogContent>
          <DialogHeader data-testid="hdr" className="pr-14 sm:pr-20">
            <DialogTitle>Título</DialogTitle>
            <DialogDescription>Descripción</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>,
    );
    expect(screen.getByTestId("hdr")).toHaveClass("pr-14", "sm:pr-20");

    rerender(
      <Dialog open>
        <DialogContent>
          <DialogHeader data-testid="hdr" className="px-6">
            <DialogTitle>Título</DialogTitle>
            <DialogDescription>Descripción</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>,
    );
    const hdr = screen.getByTestId("hdr");
    expect(hdr).toHaveClass("px-6", "pr-14", "sm:pr-20");
    expect(hdr.className.indexOf("pr-14")).toBeGreaterThan(hdr.className.indexOf("px-6"));
  });
});

describe("Round 3 · DateTimePickerMx y MonthPickerMx mensajes específicos", () => {
  it("DateTimePickerMx distingue formato vs rango horario y conserva fechaDraft para cambiarHora", async () => {
    function Harness() {
      const [val, setVal] = useState("2026-10-13T12:00");
      return (
        <DateTimePickerMx
          aria-label="Cita"
          value={val}
          min="2026-10-13T10:00"
          max="2026-10-13T18:00"
          onChange={setVal}
        />
      );
    }
    render(<Harness />);
    const input = screen.getByRole("textbox", { name: "Cita" });

    fireEvent.paste(input, { clipboardData: { getData: () => "no-es-fecha" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Fecha inválida. Usa DD/MM/AAAA HH:MM.");

    // Hora fuera de rango purga value pero conserva fechaDraft=2026-10-13.
    fireEvent.paste(input, { clipboardData: { getData: () => "2026-10-13 08:30" } });
    expect(screen.getByRole("alert"))
      .toHaveTextContent("La fecha y hora deben estar entre el 13/10/2026 10:00 y el 13/10/2026 18:00.");

    // Abrir calendario y corregir hora debe emitir sin volver a pulsar el día.
    fireEvent.keyDown(input, { key: "F4" });
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("Hora", { selector: "input" }), { target: { value: "14:00" } });
    expect(input).toHaveValue("13/10/2026 14:00");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("MonthPickerMx distingue error de formato vs error de rango MM/AAAA", () => {
    const { rerender } = render(
      <MonthPickerMx aria-label="Periodo" value="2026-06" min="2026-04" max="2026-08" onChange={vi.fn()} />,
    );
    const input = screen.getByRole("textbox", { name: "Periodo" });

    fireEvent.paste(input, { clipboardData: { getData: () => "2026-99" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Periodo inválido. Usa MM/AAAA.");

    fireEvent.paste(input, { clipboardData: { getData: () => "2026-02" } });
    expect(screen.getByRole("alert")).toHaveTextContent("El periodo debe estar entre 04/2026 y 08/2026.");

    rerender(<MonthPickerMx aria-label="Periodo" value="2026-06" min="2026-04" onChange={vi.fn()} />);
    fireEvent.paste(input, { clipboardData: { getData: () => "2026-02" } });
    expect(screen.getByRole("alert")).toHaveTextContent("El periodo debe ser igual o posterior a 04/2026.");

    rerender(<MonthPickerMx aria-label="Periodo" value="2026-06" max="2026-08" onChange={vi.fn()} />);
    fireEvent.paste(input, { clipboardData: { getData: () => "2026-10" } });
    expect(screen.getByRole("alert")).toHaveTextContent("El periodo debe ser igual o anterior a 08/2026.");
  });
});

describe("Round 3 · Empty states y FaltantesHint", () => {
  it("ErrorStateInline acepta retryLabel y usa tipografía semántica", () => {
    render(<ErrorStateInline title="Error" message="Detalle" onRetry={vi.fn()} retryLabel="Volver a intentar" />);
    expect(screen.getByRole("button", { name: "Volver a intentar" })).toBeInTheDocument();
    expect(screen.getByText("Error")).toHaveClass("text-body");
    expect(screen.getByText("Detalle")).toHaveClass("text-body-sm");
  });

  it("EmptyState usa text-section/text-body y focus-visible", () => {
    render(
      <EmptyState
        icon={Ship}
        title="Sin datos"
        description="Crea el primero"
        primaryAction={{ label: "Crear", onClick: vi.fn() }}
      />,
    );
    expect(screen.getByRole("heading", { name: "Sin datos" })).toHaveClass("text-section");
    expect(screen.getByText("Crea el primero")).toHaveClass("text-body");
    const [iconBtn] = screen.getAllByRole("button", { name: "Crear" });
    expect(iconBtn).toHaveClass("focus-visible:outline-hidden", "focus-visible:ring-2");
  });

  it("EmptyStateInline compact usa tap target móvil y FaltantesHint oculta icono", () => {
    const { container } = render(
      <>
        <EmptyStateInline
          density="compact"
          message="Vacío"
          hint="Ayuda"
          action={{ label: "Agregar", onClick: vi.fn() }}
        />
        <FaltantesHint items={["Cliente"]} />
      </>,
    );
    expect(screen.getByText("Vacío")).toHaveClass("text-body-sm");
    expect(screen.getByText("Ayuda")).toHaveClass("text-label");
    expect(screen.getByRole("button", { name: "Agregar" })).toHaveClass("min-h-11", "md:h-7", "text-label");
    expect(container.querySelector("svg[aria-hidden='true']")).not.toBeNull();
  });

  it("Hint habilita tooltip en botón deshabilitado con wrapper y suppressed lo oculta", async () => {
    const view = (suppressed: boolean) => (
      <TooltipProvider delayDuration={0}>
        <Hint label="Motivo de bloqueo" delayDuration={0} suppressed={suppressed}>
          <span className="inline-flex" tabIndex={0}>
            <Button disabled>Guardar</Button>
          </span>
        </Hint>
      </TooltipProvider>
    );
    const { rerender } = render(view(false));
    const wrapper = screen.getByRole("button", { name: "Guardar" }).parentElement!;
    fireEvent.focus(wrapper);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Motivo de bloqueo");

    rerender(view(true));
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });
});
