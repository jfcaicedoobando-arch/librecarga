import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MarcarLlegadaForm } from "../MarcarLlegadaForm";

vi.mock("@/lib/date/today", () => ({
  todayLocalISO: () => "2026-10-15",
}));

describe("MarcarLlegadaForm", () => {
  it("bloquea el envío cuando la fecha de llegada real es inválida", async () => {
    const onSubmit = vi.fn();
    render(
      <MarcarLlegadaForm
        destinoDefault="Manzanillo"
        etd="2026-10-10"
        isPending={false}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />,
    );

    const campo = screen.getByLabelText("Fecha de llegada real *");
    const submit = screen.getByRole("button", { name: "Registrar llegada real" });
    await waitFor(() => expect(submit).toBeEnabled());

    fireEvent.change(campo, { target: { value: "99/99/9999" } });
    fireEvent.blur(campo);
    expect(submit).toBeDisabled();
    fireEvent.submit(campo.closest("form")!);
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.change(campo, { target: { value: "12/10/2026" } });
    fireEvent.blur(campo);
    await waitFor(() => expect(submit).toBeEnabled());
  });
});
