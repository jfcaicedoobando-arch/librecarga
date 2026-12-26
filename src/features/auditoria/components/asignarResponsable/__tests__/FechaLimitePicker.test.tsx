import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FechaLimitePicker } from "../FechaLimitePicker";

describe("FechaLimitePicker", () => {
  afterEach(() => vi.useRealTimers());

  it("muestra la fecha formateada, actualiza a Date local y limpia a undefined", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-13T12:00:00-06:00"));
    const onChange = vi.fn();
    const { rerender } = render(
      <FechaLimitePicker fechaLimite={new Date(2026, 9, 15)} onChange={onChange} />,
    );

    const input = screen.getByLabelText("Fecha límite (opcional)");
    expect(input).toHaveValue("15/10/2026");

    fireEvent.change(input, { target: { value: "22/10/2026" } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenLastCalledWith(new Date(2026, 9, 22));

    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenLastCalledWith(undefined);

    rerender(<FechaLimitePicker fechaLimite={undefined} onChange={onChange} />);
    expect(input).toHaveValue("");
  });
});
