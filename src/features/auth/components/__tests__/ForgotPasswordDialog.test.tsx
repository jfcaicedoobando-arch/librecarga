import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ForgotPasswordDialog } from "../ForgotPasswordDialog";

const requestReset = vi.hoisted(() => vi.fn());
vi.mock("@/features/auth/services", () => ({
  requestPasswordReset: requestReset,
}));

describe("ForgotPasswordDialog", () => {
  it("envía el enlace y cierra el diálogo desde el botón Cerrar con type=button", async () => {
    requestReset.mockResolvedValue(undefined);
    const onOpenChange = vi.fn();
    render(
      <ForgotPasswordDialog open onOpenChange={onOpenChange} defaultEmail="ana@empresa.mx" />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Enviar enlace" }));

    await waitFor(() => expect(requestReset).toHaveBeenCalledWith(
      "ana@empresa.mx",
      `${window.location.origin}/reset-password`,
    ));
    expect(await screen.findByText("Enlace enviado")).toBeVisible();

    const cerrarFooter = screen
      .getAllByRole("button", { name: "Cerrar" })
      .find((btn) => btn.textContent?.trim() === "Cerrar" && !btn.querySelector(".sr-only"));
    expect(cerrarFooter).toHaveAttribute("type", "button");
    fireEvent.click(cerrarFooter as HTMLButtonElement);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
