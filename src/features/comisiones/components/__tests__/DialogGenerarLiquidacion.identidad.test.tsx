import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { DialogGenerarLiquidacion } from "../DialogGenerarLiquidacion";
const { generar, forceNullClose } = vi.hoisted(() => ({ generar: vi.fn(), forceNullClose: { value: false } }));
vi.mock("@/lib/contexts/OrganizationContext", () => ({ useOrganization: () => ({ organizationId: "org-prueba" }) }));
vi.mock("@/features/comisiones/hooks", () => ({ useGenerarLiquidacion: () => ({ mutate: generar, isPending: false }) }));
vi.mock("@/components/shared/formDialogCloseContext", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/components/shared/formDialogCloseContext")>();
  return { ...mod, useFormDialogCerrar: () => { const real = mod.useFormDialogCerrar(); return forceNullClose.value ? null : real; } };
});

describe("Generación de comisiones requiere identidad distinguible", () => {
  it("sin nombre no puede seleccionarse ni generar", () => {
    render(<DialogGenerarLiquidacion open onOpenChange={vi.fn()} vendedoras={[{
      id: "v1", nombre: "Nombre no capturado", email: null, identidadResuelta: false, estadoIdentidad: "sin_nombre",
    }]} />);
    expect(screen.getByRole("button", { name: "Generar" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent(/identidad distinguible/);
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
    expect(screen.getByRole("option", { name: "Nombre no capturado" })).toHaveAttribute("aria-disabled", "true");
    expect(generar).not.toHaveBeenCalled();
  });
  it("correo autorizado identifica a una vendedora aunque full_name sea null", () => {
    const onOpenChange = vi.fn();
    generar.mockClear();
    render(<DialogGenerarLiquidacion open onOpenChange={onOpenChange} vendedoras={[{
      id: "v1", nombre: "vendedora@example.test", email: "vendedora@example.test", identidadResuelta: true, estadoIdentidad: "resuelta",
    }]} />);
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: "vendedora@example.test" }));
    const periodo = screen.getByRole("textbox", { name: "Periodo" });
    expect(periodo).toHaveAttribute("id", "liquidacion-periodo");
    fireEvent.change(periodo, { target: { value: "01/2025" } });
    fireEvent.blur(periodo);
    expect(screen.getByRole("button", { name: "Generar" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Generar" }));
    // Segundo clic mientras el envío está en vuelo se ignora.
    fireEvent.click(screen.getByRole("button", { name: "Generar" }));
    expect(generar).toHaveBeenCalledTimes(1);
    expect(generar).toHaveBeenCalledWith({ vendedora_id: "v1", periodo: "2025-01", organization_id: "org-prueba" }, expect.anything());
    const callbacks = generar.mock.calls[0][1] as { onSuccess: () => void; onSettled: () => void };
    callbacks.onSuccess();
    callbacks.onSettled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
    // Tras onSettled permite volver a enviar.
    fireEvent.click(screen.getByRole("button", { name: "Generar" }));
    expect(generar).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    fireEvent.click(screen.getByRole("button", { name: "Descartar" }));
    expect(onOpenChange).toHaveBeenCalledTimes(2);
  });
  it("DialogGenerarLiquidacion cierra con Cancelar mediante fallback sin contexto", () => {
    const onOpenChange = vi.fn();
    forceNullClose.value = true;
    try {
      render(<DialogGenerarLiquidacion open onOpenChange={onOpenChange} vendedoras={[]} />);
      fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    } finally {
      forceNullClose.value = false;
    }
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
