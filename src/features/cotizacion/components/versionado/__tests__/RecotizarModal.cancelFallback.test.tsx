import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/features/cotizacion/hooks/useVersionadoCotizacion", () => ({
  useRecotizarCotizacion: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/components/shared/FormDialogShell", () => ({
  FormDialogShell: ({ open, footer, children }: { open: boolean; footer: ReactNode; children: ReactNode }) =>
    open ? <div>{children}{footer}</div> : null,
}));

import { RecotizarModal } from "../RecotizarModal";

describe("RecotizarModal fallback de cierre", () => {
  it("RecotizarModal invoca onOpenChange(false) desde el botón Cancelar fuera de FormDialogShell", () => {
    const onOpenChange = vi.fn();
    render(
      <RecotizarModal open onOpenChange={onOpenChange} cotizacionId="c1" versionActual={1} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });
});
