import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { CotizacionPlantilla } from "@/features/cotizacion/hooks/useCotizacionPlantillas";

vi.mock("@/lib/ui/appFeedback", () => ({
  notifyError: vi.fn(),
  notifySuccess: vi.fn(),
}));
vi.mock("@/features/cotizacion/hooks/useCotizacionPlantillas", () => ({
  useActualizarPlantilla: () => ({ isPending: false, mutateAsync: vi.fn() }),
}));

import { EditarPlantillaDialog } from "../EditarPlantillaDialog";

const plantilla: CotizacionPlantilla = {
  id: "pl-1",
  organization_id: "org-1",
  usuario_id: "u-1",
  nombre: "Ruta Asia",
  descripcion: "Base semanal",
  visibilidad: "yo",
  payload: { version: 1, values: {} },
  veces_usada: 0,
  ultima_uso_at: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

describe("EditarPlantillaDialog", () => {
  it("permite cambiar la visibilidad de la plantilla", () => {
    render(
      <EditarPlantillaDialog
        plantilla={plantilla}
        organizationId="org-1"
        open
        onOpenChange={vi.fn()}
      />,
    );

    const soloYo = screen.getByRole("radio", { name: "Sólo yo" });
    const todaOrg = screen.getByRole("radio", { name: "Toda la organización" });
    expect(soloYo).toBeChecked();
    expect(todaOrg).not.toBeChecked();

    fireEvent.click(todaOrg);
    expect(todaOrg).toBeChecked();
    expect(soloYo).not.toBeChecked();
  });
});
