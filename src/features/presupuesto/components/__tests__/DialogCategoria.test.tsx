/** @vitest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DialogCategoria } from "../DialogCategoria";

const crearMock = vi.fn().mockResolvedValue(undefined);
const actualizarMock = vi.fn().mockResolvedValue(undefined);
const forceNullClose = vi.hoisted(() => ({ value: false }));
vi.mock("@/components/shared/formDialogCloseContext", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/components/shared/formDialogCloseContext")>();
  return { ...mod, useFormDialogCerrar: () => { const real = mod.useFormDialogCerrar(); return forceNullClose.value ? null : real; } };
});

vi.mock("@/features/presupuesto/hooks", () => ({
  useCrearCategoriaPresupuesto: () => ({ mutateAsync: crearMock, isPending: false }),
  useActualizarCategoriaPresupuesto: () => ({ mutateAsync: actualizarMock, isPending: false }),
}));

vi.mock("@/lib/ui/appFeedback", () => ({
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
}));

describe("DialogCategoria", () => {
  it("vincula la casilla Activa y envía el valor actualizado al crear", async () => {
    const onOpenChange = vi.fn();
    render(<DialogCategoria open onOpenChange={onOpenChange} />);

    fireEvent.change(screen.getByLabelText("Nombre *"), { target: { value: "Software" } });
    fireEvent.change(screen.getByLabelText("Orden"), { target: { value: "10" } });
    const activa = screen.getByRole("checkbox", { name: "Activa" });
    expect(activa).toBeChecked();
    fireEvent.click(activa);
    expect(activa).not.toBeChecked();

    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => {
      expect(crearMock).toHaveBeenCalledWith({
        nombre: "Software",
        orden: 10,
        activa: false,
        tipo_contable: "Administracion",
      });
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("cierra el diálogo al pulsar Cancelar cuando no hay cambios (fallback sin contexto)", () => {
    const onOpenChange = vi.fn();
    forceNullClose.value = true;
    try {
      render(<DialogCategoria open onOpenChange={onOpenChange} />);
      fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    } finally {
      forceNullClose.value = false;
    }
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
