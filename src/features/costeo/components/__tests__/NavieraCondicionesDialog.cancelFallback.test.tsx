import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/lib/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ organizationId: "org-1" }),
}));
vi.mock("@/features/costeo/components/NavieraCondicionForm", () => ({
  NavieraCondicionForm: () => null,
}));
vi.mock("@/features/costeo/components/DemorasTarifaEditor", () => ({
  DemorasTarifaEditor: () => null,
}));
vi.mock("@/components/shared/FormDialogShell", () => ({
  FormDialogShell: ({ open, footer, children }: { open: boolean; footer: ReactNode; children: ReactNode }) =>
    open ? <div>{children}{footer}</div> : null,
}));

import { NavieraCondicionesDialog } from "../NavieraCondicionesDialog";

describe("NavieraCondicionesDialog fallback de cierre", () => {
  it("invoca onOpenChange(false) desde el botón Cerrar fuera de FormDialogShell", () => {
    const onOpenChange = vi.fn();
    render(
      <NavieraCondicionesDialog
        seleccion={{ naviera_id: "n-1", naviera_nombre: "MSC", naviera_code: "MSC", condicion: null }}
        onOpenChange={onOpenChange}
        onSaved={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }));
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });
});
