import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import NuevoUsuarioDialog from "../NuevoUsuarioDialog";

vi.mock("@/features/admin/hooks/usuario", () => ({
  useCreateUser: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/features/admin/hooks", () => ({
  useOrganizationsList: () => ({ data: [] }),
}));
vi.mock("@/lib/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ organization: { id: "org-1", nombre: "LibreCarga" } }),
}));

function Harness() {
  const [open, setOpen] = useState(true);
  return (
    <TooltipProvider>
      <NuevoUsuarioDialog open={open} onOpenChange={setOpen} onCreated={vi.fn()} />
    </TooltipProvider>
  );
}

describe("NuevoUsuarioDialog — cierre con Escape desde campos enfocados", () => {
  it("cierra el modal al presionar Escape con el input de email enfocado aunque haya un tooltip en el DOM", async () => {
    render(<Harness />);
    const emailInput = screen.getByLabelText(/email/i);
    emailInput.focus();

    const tooltipWrapper = document.createElement("div");
    tooltipWrapper.setAttribute("data-radix-popper-content-wrapper", "");
    tooltipWrapper.innerHTML = '<span role="tooltip">Generar contraseña fuerte</span>';
    document.body.appendChild(tooltipWrapper);

    fireEvent.keyDown(emailInput, { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    tooltipWrapper.remove();
  });
});
