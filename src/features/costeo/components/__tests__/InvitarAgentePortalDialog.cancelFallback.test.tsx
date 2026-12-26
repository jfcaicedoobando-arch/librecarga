import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/lib/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ organizationId: "org-1" }),
}));
vi.mock("@/lib/ui/appFeedback", () => ({
  notifyError: vi.fn(),
  notifySuccess: vi.fn(),
}));
vi.mock("@/components/shared/FormDialogShell", () => ({
  FormDialogShell: ({ open, footer, children }: { open: boolean; footer: ReactNode; children: ReactNode }) =>
    open ? <div>{children}{footer}</div> : null,
}));

import { InvitarAgentePortalDialog } from "../InvitarAgentePortalDialog";

describe("InvitarAgentePortalDialog fallback de cierre", () => {
  it("InvitarAgentePortalDialog invoca onOpenChange(false) desde el botón Cancelar fuera de FormDialogShell", () => {
    const onOpenChange = vi.fn();
    render(
      <InvitarAgentePortalDialog
        agente={{
          id: "ag-1",
          nombre: "Agente Test",
          proveedor_id: "prov-1",
          pais: "CN",
          dias_credito: 30,
          contacto_tarifario: null,
          email: "agente@example.com",
          activo: true,
        }}
        onOpenChange={onOpenChange}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });
});
