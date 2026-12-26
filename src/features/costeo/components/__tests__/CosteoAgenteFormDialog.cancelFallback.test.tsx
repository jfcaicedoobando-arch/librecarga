import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/components/shared/FormDialogShell", () => ({
  FormDialogShell: ({ open, footer, children }: { open: boolean; footer: ReactNode; children: ReactNode }) =>
    open ? <div>{children}{footer}</div> : null,
}));
vi.mock("../AltaRapidaProveedorAgente", () => ({
  AltaRapidaProveedorAgente: () => null,
}));

import { CosteoAgenteFormDialog } from "../CosteoAgenteFormDialog";

describe("CosteoAgenteFormDialog fallback de cierre", () => {
  it("CosteoAgenteFormDialog invoca onOpenChange(false) desde el botón Cancelar fuera de FormDialogShell", () => {
    const onOpenChange = vi.fn();
    render(
      <CosteoAgenteFormDialog
        open
        onOpenChange={onOpenChange}
        editando={false}
        form={{ nombre: "", proveedor_id: "", dias_credito: 0 }}
        setForm={vi.fn()}
        proveedores={[]}
        intentoEnvio={false}
        isPending={false}
        onSubmit={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });
});
