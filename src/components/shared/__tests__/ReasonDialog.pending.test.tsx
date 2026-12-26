import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ReasonDialog } from "../ReasonDialog";

const cerrarState = vi.hoisted(() => ({ sinContexto: false }));
vi.mock("@/components/shared/formDialogCloseContext", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/shared/formDialogCloseContext")>();
  return {
    ...actual,
    useFormDialogCerrar: () => {
      const real = actual.useFormDialogCerrar();
      return cerrarState.sinContexto ? null : real;
    },
  };
});

describe("ReasonDialog pending guard", () => {
  it("no ejecuta onConfirm cuando pending es true", () => {
    const onConfirm = vi.fn();
    render(
      <ReasonDialog
        open
        onOpenChange={vi.fn()}
        onConfirm={onConfirm}
        title="Rechazar"
        pending
      />,
    );
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Motivo válido" } });
    fireEvent.click(screen.getByRole("button", { name: /Procesando/ }));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("ReasonDialog ejecuta el fallback onCancelar cuando no hay cierre guardado del shell", () => {
    const onOpenChange = vi.fn();
    cerrarState.sinContexto = true;
    try {
      render(<ReasonDialog open onOpenChange={onOpenChange} onConfirm={vi.fn()} title="Rechazar" />);
      fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
      expect(onOpenChange).toHaveBeenCalledWith(false);
    } finally {
      cerrarState.sinContexto = false;
    }
  });
});
