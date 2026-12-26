/** @vitest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LiquidacionRow } from "@/features/comisiones/services";

const cancelarState = vi.hoisted(() => ({ mutate: vi.fn(), isPending: false }));
const forceNullClose = vi.hoisted(() => ({ value: false }));
vi.mock("@/features/comisiones/hooks", () => ({
  useCancelarLiquidacion: () => cancelarState,
}));
vi.mock("@/components/shared/formDialogCloseContext", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/components/shared/formDialogCloseContext")>();
  return { ...mod, useFormDialogCerrar: () => { const real = mod.useFormDialogCerrar(); return forceNullClose.value ? null : real; } };
});

import { DialogCancelarLiquidacion } from "../DialogCancelarLiquidacion";

const liq = {
  id: "liq-1",
  periodo: "2026-10",
  total_mxn: 12500,
} as unknown as LiquidacionRow;

describe("DialogCancelarLiquidacion", () => {
  beforeEach(() => {
    cancelarState.mutate.mockReset();
    cancelarState.isPending = false;
  });

  it("cierra el diálogo al pulsar Regresar cuando no hay petición en curso (fallback sin contexto)", () => {
    const onOpenChange = vi.fn();
    forceNullClose.value = true;
    try {
      render(<DialogCancelarLiquidacion open onOpenChange={onOpenChange} liq={liq} />);
      fireEvent.click(screen.getByRole("button", { name: "Regresar" }));
    } finally {
      forceNullClose.value = false;
    }
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(cancelarState.mutate).not.toHaveBeenCalled();
  });

  it("mantiene Regresar deshabilitado cuando cancelar.isPending es true", () => {
    const onOpenChange = vi.fn();
    cancelarState.isPending = true;
    render(<DialogCancelarLiquidacion open onOpenChange={onOpenChange} liq={liq} />);
    expect(screen.getByRole("button", { name: "Regresar" })).toBeDisabled();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
