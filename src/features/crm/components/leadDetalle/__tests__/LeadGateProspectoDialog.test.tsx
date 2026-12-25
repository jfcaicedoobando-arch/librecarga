import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import LeadGateProspectoDialog from "../LeadGateProspectoDialog";

describe("LeadGateProspectoDialog", () => {
  it("lista los campos faltantes y cierra al pulsar Cerrar", () => {
    const onOpenChange = vi.fn();
    const onIrAlPerfil = vi.fn();
    render(
      <LeadGateProspectoDialog
        open
        onOpenChange={onOpenChange}
        faltantes={["Sector / giro", "Mercancía"]}
        onIrAlPerfil={onIrAlPerfil}
      />,
    );

    expect(screen.getByText("Sector / giro")).toBeInTheDocument();
    expect(screen.getByText("Mercancía")).toBeInTheDocument();

    const cerrarFooter = screen
      .getAllByRole("button", { name: "Cerrar" })
      .find((btn) => btn.textContent?.trim() === "Cerrar");
    expect(cerrarFooter).toBeDefined();
    fireEvent.click(cerrarFooter!);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onIrAlPerfil).not.toHaveBeenCalled();
  });

  it("cierra el diálogo y navega al Perfil ICP al confirmar", () => {
    const onOpenChange = vi.fn();
    const onIrAlPerfil = vi.fn();
    render(
      <LeadGateProspectoDialog
        open
        onOpenChange={onOpenChange}
        faltantes={["Rutas"]}
        onIrAlPerfil={onIrAlPerfil}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Ir al Perfil ICP" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onIrAlPerfil).toHaveBeenCalledOnce();
  });
});
