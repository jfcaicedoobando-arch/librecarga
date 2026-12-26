import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "../alert-dialog";
import { DatePickerMx } from "../date-picker-mx";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "../dropdown-menu";
import { ErrorDetailsDialog } from "../ErrorDetailsDialog";
import { MonthPickerMx } from "../month-picker-mx";
import { clearErrorReports, openErrorReport } from "@/lib/diagnostics/errorDetailsStore";
import { buildErrorReport } from "@/lib/ui/errorReport";

afterEach(() => {
  cleanup();
  clearErrorReports();
  document.querySelectorAll("[data-test-popper]").forEach((el) => el.remove());
  vi.restoreAllMocks();
});

describe("Coverage · ErrorDetailsDialog", () => {
  it("copia el reporte en Markdown al hacer clic en Copiar reporte", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    openErrorReport(buildErrorReport({ title: "Error de red", requestId: "req-42" }));
    render(<ErrorDetailsDialog />);
    fireEvent.click(screen.getByRole("button", { name: "Copiar reporte" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Reporte copiado"));
    expect(writeText.mock.calls[0][0]).toContain("Error de red");
  });
});

describe("Coverage · AlertDialog y DropdownMenuSubContent", () => {
  it("AlertDialogContent ejecuta onEscapeKeyDown y bloquea Escape si hay popper abierto", () => {
    const onEscape = vi.fn();
    render(
      <AlertDialog open>
        <AlertDialogContent onEscapeKeyDown={onEscape}>
          <AlertDialogTitle>Borrar</AlertDialogTitle>
          <AlertDialogDescription>Seguro</AlertDialogDescription>
        </AlertDialogContent>
      </AlertDialog>,
    );
    const wrapper = document.createElement("div");
    wrapper.setAttribute("data-radix-popper-content-wrapper", "");
    wrapper.setAttribute("data-test-popper", "");
    wrapper.innerHTML = '<div data-state="open" role="dialog"></div>';
    document.body.appendChild(wrapper);

    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(onEscape).not.toHaveBeenCalled();

    wrapper.remove();
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(onEscape).toHaveBeenCalledOnce();
  });

  it("DropdownMenuSubContent detiene propagación de Escape y reenvía onEscapeKeyDown", () => {
    const onSubEscape = vi.fn();
    const onParentEscape = vi.fn();
    render(
      <div onKeyDown={(e) => { if (e.key === "Escape") onParentEscape(); }}>
        <DropdownMenu open>
          <DropdownMenuTrigger asChild><button type="button">Menú</button></DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuSub open>
              <DropdownMenuSubTrigger>Más</DropdownMenuSubTrigger>
              <DropdownMenuSubContent onEscapeKeyDown={onSubEscape}>
                <DropdownMenuItem>Subopción</DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>,
    );
    fireEvent.keyDown(screen.getByRole("menuitem", { name: "Subopción" }), { key: "Escape" });
    expect(onSubEscape).toHaveBeenCalledOnce();
    expect(onParentEscape).not.toHaveBeenCalled();
  });
});

describe("Coverage · DatePickerMxCalendar onEscapeKeyDown", () => {
  it("cierra el calendario con Escape desde un día y devuelve foco al input", async () => {
    render(<DatePickerMx aria-label="Fecha" value="2026-10-13" onChange={vi.fn()} />);
    const input = screen.getByRole("textbox", { name: "Fecha" });
    fireEvent.keyDown(input, { key: "F4" });
    const dialog = within(await screen.findByRole("dialog"));
    const day = dialog.getByRole("button", { name: /14 de octubre de 2026/ });
    fireEvent.keyDown(day, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(input).toHaveFocus();
  });
});

describe("Coverage · MonthPickerMx y useMonthPickerMxValor", () => {
  it("cubre Escape en input/panel, Enter, atajos de segmento y limpiar periodo", async () => {
    function Harness() {
      const [val, setVal] = useState("2026-06");
      return <MonthPickerMx aria-label="Periodo" value={val} min="2026-04" max="2026-08" onChange={setVal} />;
    }
    render(<Harness />);
    const input = screen.getByRole<HTMLInputElement>("textbox", { name: "Periodo" });

    // Escape en input con popover abierto.
    fireEvent.keyDown(input, { key: "F4" });
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(fireEvent.keyDown(input, { key: "Escape" })).toBe(false);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    // Escape desde el panel devuelve foco al input.
    fireEvent.keyDown(input, { key: "F4" });
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.keyDown(dialog.getByRole("button", { name: "Jul" }), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(input).toHaveFocus();

    // Atajo de segmento (ArrowUp sobre mes).
    input.setSelectionRange(0, 0);
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(input).toHaveValue("07/2026");

    // Enter con borrador distinto confirma y previene submit.
    fireEvent.change(input, { target: { value: "08/2026" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input).toHaveValue("08/2026");

    // Botón limpiar periodo.
    fireEvent.click(screen.getByRole("button", { name: "Limpiar periodo" }));
    expect(input).toHaveValue("");
  });

  it("cubre emisión fuera de rango, commit vacío/inválido y borrado por handleChange", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <MonthPickerMx aria-label="Periodo" value="2026-06" min="2026-04" max="2026-08" onChange={onChange} />,
    );
    const input = screen.getByRole("textbox", { name: "Periodo" });

    // Fuera de rango vía paste -> emitir() purga valor y marca inválido.
    fireEvent.paste(input, { clipboardData: { getData: () => "2026-02" } });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(onChange).toHaveBeenCalledWith("");

    // Borrado por handleChange cuando value es no vacío.
    fireEvent.change(input, { target: { value: "" } });
    expect(onChange).toHaveBeenCalledWith("");

    // Commit con texto inválido.
    fireEvent.change(input, { target: { value: "99/2026" } });
    fireEvent.blur(input);
    expect(screen.getByRole("alert")).toBeInTheDocument();

    // Commit vacío con clearable=true limpia value.
    onChange.mockClear();
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledWith("");

    // Commit vacío con clearable=false restaura display del value.
    onChange.mockClear();
    rerender(
      <MonthPickerMx aria-label="Periodo" value="2026-06" clearable={false} onChange={onChange} />,
    );
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);
    expect(input).toHaveValue("06/2026");
    expect(onChange).not.toHaveBeenCalled();
  });
});
