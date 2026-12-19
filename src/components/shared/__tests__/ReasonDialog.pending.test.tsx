import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ReasonDialog } from "../ReasonDialog";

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
});
