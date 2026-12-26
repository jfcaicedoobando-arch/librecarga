/** @vitest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AnticipoProveedorRow } from "../../hooks/useAnticiposProveedor";

const forceNullClose = vi.hoisted(() => ({ value: false }));
vi.mock("@/features/anticipos-proveedor/hooks/useAnticipoProveedorMutations", () => ({
  useVincularAnticipoEmbarque: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("../EmbarqueAnticipoPicker", () => ({
  EmbarqueAnticipoPicker: () => <div data-testid="embarque-picker" />,
}));
vi.mock("@/components/shared/formDialogCloseContext", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/components/shared/formDialogCloseContext")>();
  return { ...mod, useFormDialogCerrar: () => { const real = mod.useFormDialogCerrar(); return forceNullClose.value ? null : real; } };
});

import { VincularEmbarqueAnticipoDialog } from "../VincularEmbarqueAnticipoDialog";

describe("VincularEmbarqueAnticipoDialog", () => {
  it("VincularEmbarqueAnticipoDialog cierra con Cancelar mediante fallback sin contexto", () => {
    const onOpenChange = vi.fn();
    const anticipo = { id: "ant-1", embarque_id: null, embarque_expediente: null } as unknown as AnticipoProveedorRow;
    forceNullClose.value = true;
    try {
      render(<VincularEmbarqueAnticipoDialog open onOpenChange={onOpenChange} anticipo={anticipo} />);
      fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    } finally {
      forceNullClose.value = false;
    }
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
