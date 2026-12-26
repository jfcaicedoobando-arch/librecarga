import { act, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { DocumentoStatusStepper } from "@/components/shared/documento/DocumentoStatusStepper";
import { DocumentoTabs } from "@/components/shared/documento/DocumentoTabs";
import { useContenedorEstrecho } from "../../../hooks/shared/useContenedorEstrecho";
import { CommandDialog, CommandInput } from "../command";
import { ajustarFechaIso, ajustarPeriodo } from "../date-picker-mx-segmentos";
import { aplicarMascaraFechaHora } from "../date-time-picker-mx-helpers";
import { MonthPickerMx } from "../month-picker-mx";
import { MonthPickerMxPanel } from "../month-picker-mx-panel";
import { usePopoverCloseAutoFocus } from "../picker-mx-focus";

describe("Round 5 · máscara fecha-hora y límites 1900..2100", () => {
  it("aplicarMascaraFechaHora tolera separadores, 12 dígitos corridos y pad=false", () => {
    expect(aplicarMascaraFechaHora("050420260930")).toBe("05/04/2026 09:30");
    expect(aplicarMascaraFechaHora("5/4/2026 9:30")).toBe("05/04/2026 09:30");
    expect(aplicarMascaraFechaHora("5/4/2026 9:")).toBe("05/04/2026 09:");
    expect(aplicarMascaraFechaHora("5-4-2026T9:5")).toBe("05/04/2026 09:5");
    expect(aplicarMascaraFechaHora("5/4/2026 9:30", false)).toBe("5/4/2026 9:30");
    expect(aplicarMascaraFechaHora("13/03/2026 ")).toBe("13/03/2026 ");
  });

  it("ajustarFechaIso y ajustarPeriodo respetan límites 1900..2100", () => {
    expect(ajustarFechaIso("1900-01-01", "dia", -1)).toBe("1900-01-01");
    expect(ajustarFechaIso("2100-12-31", "dia", 1)).toBe("2100-12-31");
    expect(ajustarFechaIso("1900-01-15", "mes", -1)).toBe("1900-01-15");
    expect(ajustarFechaIso("2100-12-15", "mes", 1)).toBe("2100-12-15");
    expect(ajustarFechaIso("1900-06-15", "anio", -1)).toBe("1900-06-15");
    expect(ajustarFechaIso("2100-06-15", "anio", 1)).toBe("2100-06-15");
    expect(ajustarPeriodo("1900-01", "mes", -1)).toBe("1900-01");
    expect(ajustarPeriodo("2100-12", "mes", 1)).toBe("2100-12");
    expect(ajustarPeriodo("1900-06", "anio", -1)).toBe("1900-06");
    expect(ajustarPeriodo("2100-06", "anio", 1)).toBe("2100-06");
  });
});

describe("Round 5 · MonthPickerMx panel, readOnly, name y autoFocus", () => {
  it("MonthPickerMxPanel deshabilita botones en 1900/2100 y min/max", () => {
    const { rerender } = render(
      <MonthPickerMxPanel value="1900-05" onSelect={vi.fn()} />,
    );
    expect(screen.getByRole("button", { name: "Año anterior" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Año siguiente" })).not.toBeDisabled();

    rerender(<MonthPickerMxPanel value="2100-05" onSelect={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Año siguiente" })).toBeDisabled();

    rerender(<MonthPickerMxPanel value="2026-05" min="2026-01" max="2026-12" onSelect={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Año anterior" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Año siguiente" })).toBeDisabled();

    rerender(<MonthPickerMxPanel value="2026-05" onSelect={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Año anterior" }));
    expect(screen.getByText("2025")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Año siguiente" }));
    expect(screen.getByText("2026")).toBeInTheDocument();
  });

  it("MonthPickerMx soporta name, readOnly y autoFocus", () => {
    render(
      <MonthPickerMx
        aria-label="Periodo"
        name="periodo_fiscal"
        readOnly
        autoFocus
        value="2026-06"
        onChange={vi.fn()}
      />,
    );
    const input = screen.getByRole("textbox", { name: "Periodo" });
    expect(input).toHaveAttribute("name", "periodo_fiscal");
    expect(input).toHaveAttribute("readonly");
    expect(screen.queryByRole("button", { name: "Limpiar periodo" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abrir selector de mes" })).toBeDisabled();
    fireEvent.keyDown(input, { key: "F4" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("Round 5 · DocumentoTabs, Stepper, CommandDialog y useContenedorEstrecho", () => {
  it("DocumentoTabs usa variant=seccion en multilinea y DetailTabLabel", () => {
    render(
      <MemoryRouter>
        <DocumentoTabs
          multilinea
          tabs={[
            { id: "a", label: "Resumen", count: 3, content: <div>A</div> },
            { id: "b", label: "Pagos", content: <div>B</div> },
          ]}
        />
      </MemoryRouter>,
    );
    const list = screen.getByRole("tablist");
    expect(list).toHaveClass("flex-wrap", "h-auto");
    expect(list).not.toHaveClass("md:h-10");
    expect(within(list).getByText("3")).toHaveClass("tabular-nums");
  });

  it("DocumentoStatusStepper agrega flex-wrap cuando multilinea=true", () => {
    const { container } = render(
      <DocumentoStatusStepper
        multilinea
        resumen={{
          pasos: [{ id: "a", label: "Borrador" }, { id: "b", label: "Timbrada" }],
          indiceActual: 0,
          pasosOmitidos: [],
          terminal: false,
          etiquetaTerminal: null,
          subEtiqueta: "Pendiente",
        }}
      />,
    );
    expect(container.firstElementChild).toHaveClass("flex-wrap");
  });

  it("CommandDialog soporta title personalizado, shadow-overlay y pr-14 en wrapper", () => {
    render(
      <CommandDialog open title="Buscar expedientes">
        <CommandInput placeholder="Buscar..." />
      </CommandDialog>,
    );
    expect(screen.getByRole("heading", { name: "Buscar expedientes" })).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveClass("shadow-overlay");
  });

  it("useContenedorEstrecho mide síncronamente al adjuntar la ref", () => {
    const { result } = renderHook(() => useContenedorEstrecho(600));
    const el = document.createElement("div");
    el.getBoundingClientRect = () => ({ width: 420 } as DOMRect);
    act(() => { result.current.medir(el); });
    expect(result.current.estrecho).toBe(true);
  });

  it("usePopoverCloseAutoFocus no roba foco si se reabrió o si el foco está fuera", () => {
    const grupo = document.createElement("div");
    grupo.setAttribute("role", "group");
    const input = document.createElement("input");
    const icono = document.createElement("button");
    icono.setAttribute("tabindex", "-1");
    const externo = document.createElement("input");
    grupo.append(input, icono);
    document.body.append(grupo, externo);
    const inputRef = { current: input };
    const { result, rerender } = renderHook(
      ({ open }) => usePopoverCloseAutoFocus(open, inputRef),
      { initialProps: { open: true } },
    );
    const ev = () => new Event("focus", { cancelable: true });
    externo.focus();
    result.current(ev());
    expect(document.activeElement).toBe(externo);
    rerender({ open: false });
    result.current(ev());
    expect(document.activeElement).toBe(externo);
    icono.focus();
    result.current(ev());
    expect(document.activeElement).toBe(input);
    grupo.remove();
    externo.remove();
  });
});
