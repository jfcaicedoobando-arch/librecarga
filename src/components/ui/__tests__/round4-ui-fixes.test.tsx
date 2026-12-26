import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import EmptyState from "@/components/empty/EmptyState";
import { Ship } from "lucide-react";
import { renderBootstrapFallback } from "@/lib/bootstrap/renderBootstrapFallback";
import { showChunkRecoveryFallback } from "@/lib/errors/showChunkRecoveryFallback";
import { ajustarFechaIso, limitarIso } from "../date-picker-mx-segmentos";
import { DateTimePickerMx } from "../date-time-picker-mx";
import { MonthPickerMx } from "../month-picker-mx";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "../sheet";

describe("Round 4 · SheetHeader y botones type=button", () => {
  it("SheetHeader aplica pr-14 por defecto y preserva pr-20 explícito", () => {
    const { rerender } = render(
      <Sheet open>
        <SheetContent>
          <SheetHeader data-testid="shdr" className="px-6">
            <SheetTitle>Panel</SheetTitle>
            <SheetDescription>Detalle</SheetDescription>
          </SheetHeader>
        </SheetContent>
      </Sheet>,
    );
    expect(screen.getByTestId("shdr")).toHaveClass("pr-14");

    rerender(
      <Sheet open>
        <SheetContent>
          <SheetHeader data-testid="shdr" className="pr-20">
            <SheetTitle>Panel</SheetTitle>
            <SheetDescription>Detalle</SheetDescription>
          </SheetHeader>
        </SheetContent>
      </Sheet>,
    );
    expect(screen.getByTestId("shdr")).toHaveClass("pr-20");
    expect(screen.getByTestId("shdr")).not.toHaveClass("pr-14");
  });

  it("ErrorStateInline, EmptyState y EmptyStateInline usan type=button explícito", () => {
    render(
      <>
        <ErrorStateInline message="Error" onRetry={vi.fn()} />
        <EmptyState
          icon={Ship}
          title="Vacío"
          primaryAction={{ label: "Uno", onClick: vi.fn() }}
          secondaryAction={{ label: "Dos", onClick: vi.fn() }}
        />
        <EmptyStateInline message="Sin filas" action={{ label: "Tres", onClick: vi.fn() }} />
      </>,
    );
    expect(screen.getByRole("button", { name: "Reintentar" })).toHaveAttribute("type", "button");
    expect(screen.getByRole("button", { name: "Dos" })).toHaveAttribute("type", "button");
    expect(screen.getByRole("button", { name: "Tres" })).toHaveAttribute("type", "button");
  });
});

describe("Round 4 · segmentos fecha-hora y revalidación dinámica", () => {
  it("ajustarFechaIso preserva THH:mm y limitarIso normaliza límites fecha/hora", () => {
    expect(ajustarFechaIso("2026-06-15T14:30", "dia", 1)).toBe("2026-06-16T14:30");
    expect(ajustarFechaIso("2026-06-15T14:30", "mes", 1)).toBe("2026-07-15T14:30");
    expect(ajustarFechaIso("2026-06-15T14:30", "anio", 1)).toBe("2027-06-15T14:30");
    expect(limitarIso("2026-06-14T23:59", "2026-06-15", "2026-06-20")).toBe("2026-06-15T00:00");
    expect(limitarIso("2026-06-21T01:00", "2026-06-15", "2026-06-20")).toBe("2026-06-20T23:59");
    expect(limitarIso("2026-06-14", "2026-06-15T10:00", "2026-06-20T18:00")).toBe("2026-06-15");
  });

  it("DateTimePickerMx sincroniza horaPendiente, fechaActiva, onInvalidChange y min/max dinámico", async () => {
    const onInvalidChange = vi.fn();
    function Harness() {
      const [val, setVal] = useState("2026-10-13T12:00");
      const [min, setMin] = useState("2026-10-13T10:00");
      return (
        <>
          <button type="button" onClick={() => setMin("2026-10-13T14:00")}>Subir min</button>
          <DateTimePickerMx
            aria-label="Cita"
            value={val}
            min={min}
            max="2026-10-13T18:00"
            onChange={setVal}
            onInvalidChange={onInvalidChange}
          />
        </>
      );
    }
    render(<Harness />);
    const input = screen.getByRole("textbox", { name: "Cita" });
    fireEvent.click(screen.getByRole("button", { name: "Subir min" }));
    expect(screen.getByRole("alert")).toHaveTextContent("13/10/2026 14:00");
    expect(onInvalidChange).toHaveBeenLastCalledWith(true);

    // Mantiene el día resaltado en Calendar al abrir popover con value purgado.
    fireEvent.keyDown(input, { key: "F4" });
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByRole("button", { name: /13 de octubre de 2026, seleccionado/ })).toBeInTheDocument();
    expect(dialog.getByLabelText("Hora", { selector: "input" })).toHaveValue("12:00");

    // Backspace tras limpiar deja texto y fechaDraft vacíos (sin día seleccionado).
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.keyDown(input, { key: "Backspace" });
    expect(input).toHaveValue("");
    expect(dialog.queryByRole("button", { name: /13 de octubre de 2026, seleccionado/ })).not.toBeInTheDocument();
  });

  it("DateTimePickerMx preserva hora en ArrowUp/ArrowDown con min con hora y admite hora con max fecha", () => {
    function Harness() {
      const [val, setVal] = useState("2026-10-13T12:00");
      return (
        <DateTimePickerMx
          aria-label="Salida"
          value={val}
          min="2026-10-13T10:00"
          max="2026-10-20"
          onChange={setVal}
        />
      );
    }
    render(<Harness />);
    const input = screen.getByRole("textbox", { name: "Salida" }) as HTMLInputElement;
    input.setSelectionRange(0, 0);
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(input).toHaveValue("14/10/2026 12:00");
    input.setSelectionRange(0, 0);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input).toHaveValue("13/10/2026 12:00");

    // En fecha límite max sólo fecha, permite ajustar hora/minuto en lugar de bloquear a 00:00.
    fireEvent.paste(input, { clipboardData: { getData: () => "2026-10-20 15:30" } });
    expect(input).toHaveValue("20/10/2026 15:30");
    input.setSelectionRange(11, 11);
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(input).toHaveValue("20/10/2026 16:30");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("MonthPickerMx revalida dinámicamente al cambiar min/max", () => {
    const onInvalidChange = vi.fn();
    function Harness() {
      const [val, setVal] = useState("2026-06");
      const [min, setMin] = useState("2026-04");
      const [max, setMax] = useState("2026-10");
      return (
        <>
          <button type="button" onClick={() => setMin("2026-08")}>Subir mes</button>
          <button type="button" onClick={() => { setMin("2026-04"); setVal("2026-06"); setMax("2026-05"); }}>Bajar max</button>
          <MonthPickerMx aria-label="Mes" value={val} min={min} max={max} onChange={setVal} onInvalidChange={onInvalidChange} />
        </>
      );
    }
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Subir mes" }));
    expect(screen.getByRole("alert")).toHaveTextContent("08/2026");
    expect(onInvalidChange).toHaveBeenLastCalledWith(true);

    fireEvent.click(screen.getByRole("button", { name: "Bajar max" }));
    expect(screen.getByRole("alert")).toHaveTextContent("05/2026");
    expect(onInvalidChange).toHaveBeenLastCalledWith(true);
  });
});

describe("Round 4 · fallbacks bootstrap/chunk con tipografía semántica", () => {
  it("renderBootstrapFallback y showChunkRecoveryFallback usan text-body/text-body-sm", () => {
    const root = document.createElement("div");
    root.id = "root";
    document.body.appendChild(root);
    renderBootstrapFallback(new Error("Boom"), root);
    expect(root.querySelector("button")?.className).toContain("text-body");
    expect(root.querySelector("p.text-body-sm")?.textContent).toBe("Boom");

    showChunkRecoveryFallback();
    const notice = document.getElementById("chunk-recovery-notice");
    expect(notice?.querySelector("button")?.className).toContain("text-body");
    notice?.remove();
    root.remove();
  });
});
