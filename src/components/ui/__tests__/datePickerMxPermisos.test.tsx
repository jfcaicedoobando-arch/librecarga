import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { DateTimePickerMx } from "@/components/ui/date-time-picker-mx";
import { caretTrasMascara, parseDisplay, parseFlexible } from "@/components/ui/date-picker-mx-helpers";

const fecha = "2026-10-10";

describe("Captura de fechas bajo restricciones de edición", () => {
  it("no permite seleccionar ni borrar la fecha desde un calendario de solo lectura", () => {
    const onChange = vi.fn();
    render(<DatePickerMx readOnly value={fecha} onChange={onChange} title="Corte" />);
    const field = screen.getByRole("textbox", { name: "Corte" });
    const calendar = screen.getByRole("button", { name: "Abrir calendario" });
    fireEvent.keyDown(field, { key: "F4" });
    fireEvent.click(calendar);
    const otherDay = screen.queryByRole("button", { name: /11 de octubre de 2026/ });
    if (otherDay) fireEvent.click(otherDay);
    expect(onChange).not.toHaveBeenCalled();
    expect(field).toHaveValue("10/10/2026");
    expect(calendar).toBeDisabled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Limpiar fecha" })).not.toBeInTheDocument();
  });

  it.each(["readOnly", "disabled"])("si cambia a %s cierra el calendario y descarta la captura pendiente", async (mode) => {
    const onChange = vi.fn();
    const base = { value: fecha, onChange, title: "Corte" };
    const { rerender } = render(<DatePickerMx {...base} />);
    const field = screen.getByRole("textbox", { name: "Corte" });
    fireEvent.keyDown(field, { key: "F4" });
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    rerender(<DatePickerMx {...base} {...{ [mode]: true }} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    rerender(<DatePickerMx {...base} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.change(field, { target: { value: "09/10" } });
    rerender(<DatePickerMx {...base} {...{ [mode]: true }} />);
    fireEvent.keyDown(field, { key: "Enter" });
    fireEvent.blur(field);
    expect(field).toHaveValue("10/10/2026");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("al deshabilitar fecha y hora cierra la hora editable y mantiene el valor confirmado", async () => {
    const props = { value: fecha + "T13:45", onChange: vi.fn(), title: "Entrega" };
    const { rerender } = render(<DateTimePickerMx {...props} />);
    const field = screen.getByRole("textbox", { name: "Entrega" });
    fireEvent.keyDown(field, { key: "F4" });
    expect(await screen.findByLabelText("Hora")).toHaveValue("13:45");
    expect(screen.getByRole("grid", { name: "octubre 2026" })).toBeInTheDocument();
    rerender(<DateTimePickerMx {...props} disabled />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.keyDown(field, { key: "F4" });
    fireEvent.paste(field, { clipboardData: { getData: () => "12/10/2026" } });
    fireEvent.change(field, { target: { value: "121020261200" } });
    fireEvent.blur(field);
    rerender(<DateTimePickerMx {...props} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(field).toHaveValue("10/10/2026 13:45");
    expect(props.onChange).not.toHaveBeenCalled();
  });

  it("expone el mismo aviso de fin de semana en ambos controles y prioriza el error", () => {
    const common = { onChange: vi.fn(), avisarInhabil: true };
    const { rerender } = render(<>
      <DatePickerMx {...common} value={fecha} id="pago" aria-label="Pago" aria-describedby="ayuda" />
      <DateTimePickerMx {...common} value={fecha + "T13:45"} id="cita" />
      <span id="ayuda">Día contable</span>
    </>);
    const [warning, scheduled] = screen.getAllByRole("status");
    expect(warning).toHaveTextContent(/día inhábil: sábado/i);
    expect(scheduled?.textContent).toBe(warning?.textContent);
    expect(screen.getByRole("textbox", { name: "Pago" })).toHaveAccessibleDescription(/sábado.*Día contable/i);
    expect(document.getElementById("cita")).toHaveAccessibleDescription(/sábado/i);
    rerender(<DatePickerMx {...common} value={fecha} errorText="Fuera del periodo" />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Fuera del periodo");
    expect(screen.getByRole("textbox")).toHaveAccessibleDescription("Fuera del periodo");
  });

  it("respeta años bisiestos, fechas límite y la posición de edición", () => {
    expect(parseDisplay("29/02/2000")).toBe("2000-02-29");
    expect(parseFlexible("29/02/1900")).toBeNull();
    expect(parseDisplay("29/02/2100")).toBeNull();
    expect(parseFlexible("31/12/2100")).toBe("2100-12-31");
    expect(parseDisplay("01/01/2101")).toBeNull();
    expect([0, 3, 5, 9].map(n => caretTrasMascara("29/02/2000", n))).toEqual([0, 4, 7, 10]);
  });
});

describe("Ajustes de hora y minuto con las flechas", () => {
  it.each([
    ["2026-10-10T13:45", 11, "ArrowUp", "2026-10-10T14:45"],
    ["2026-12-31T23:59", 14, "ArrowUp", "2027-01-01T00:00"],
    ["2028-03-01T00:00", 14, "ArrowDown", "2028-02-29T23:59"],
    ["2026-10-10T13:45", 0, "ArrowUp", "2026-10-11T13:45"],
    ["2026-10-10T13:45", 12, "PageDown", "2026-09-10T13:45"],
  ] as const)("ajusta %s en la posición %i con %s", (value, pos, key, expected) => {
    const onChange = vi.fn();
    render(<DateTimePickerMx value={value} onChange={onChange} title="Entrega" />);
    const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Entrega" });
    field.setSelectionRange(pos, pos);
    fireEvent.keyDown(field, { key });
    expect(onChange).toHaveBeenCalledWith(expected);
  });

  it.each([
    ["1900-01-01T00:00", "ArrowDown"], ["2100-12-31T23:59", "ArrowUp"],
  ])("impide sobrepasar el límite de la fecha desde los minutos (%s)", (value, key) => {
    const onChange = vi.fn();
    render(<DateTimePickerMx value={value} onChange={onChange} title="Entrega" />);
    const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Entrega" });
    field.setSelectionRange(14, 14);
    fireEvent.keyDown(field, { key });
    expect(onChange).not.toHaveBeenCalled();
  });
});
