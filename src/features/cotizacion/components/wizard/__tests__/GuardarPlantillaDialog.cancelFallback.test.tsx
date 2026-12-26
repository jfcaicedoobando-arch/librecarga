import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/features/cotizacion/hooks/useCotizacionPlantillas", () => ({
  useGuardarPlantilla: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/ui/appFeedback", () => ({
  notifyError: vi.fn(),
  notifySuccess: vi.fn(),
}));
vi.mock("@/components/shared/FormDialogShell", () => ({
  FormDialogShell: ({ open, footer, children }: { open: boolean; footer: ReactNode; children: ReactNode }) =>
    open ? <div>{children}{footer}</div> : null,
}));

import { GuardarPlantillaDialog } from "../GuardarPlantillaDialog";

describe("GuardarPlantillaDialog fallback de cierre", () => {
  it("GuardarPlantillaDialog invoca onOpenChange(false) desde el botón Cancelar fuera de FormDialogShell", () => {
    const onOpenChange = vi.fn();
    render(
      <GuardarPlantillaDialog
        open
        onOpenChange={onOpenChange}
        organizationId="org-1"
        usuarioId="u-1"
        values={{}}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });
});
