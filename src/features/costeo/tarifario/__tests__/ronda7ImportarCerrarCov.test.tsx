import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ImportarTarifasDialog } from "../ImportarTarifasDialog";
import { ImportarMultimodoDialog } from "../multimodo/ImportarMultimodoDialog";

vi.mock("@/components/shared/formDialogCloseContext", () => ({
  FormDialogCloseContext: { Provider: ({ children }: { children: React.ReactNode }) => children },
  useFormDialogCerrar: () => null,
}));
vi.mock("@/lib/contexts/OrganizationContext", () => ({ useOrganization: () => ({ organizationId: "org-1" }) }));
vi.mock("@/features/costeo/services/agentes", () => ({ fetchCosteoAgentes: async () => [] }));
vi.mock("@/features/costeo/services/navieras", () => ({ fetchNavierasCatalogo: async () => [] }));
vi.mock("@/features/costeo/services/rutas", () => ({ fetchCosteoRutas: async () => [] }));
vi.mock("@/features/costeo/services/tarifas/crear", () => ({ crearTarifa: vi.fn() }));
vi.mock("@/features/costeo/services/tarifas/crearMultimodo", () => ({ crearTarifaMultimodo: vi.fn() }));
vi.mock("@/lib/xlsx/readWorkbook", () => ({ readWorkbook: async () => [] }));
vi.mock("@/generators/exportCsv", () => ({ exportToCsv: vi.fn() }));

describe("Ronda 7 · fallback cerrar en importadores", () => {
  it("ImportarTarifasDialog e ImportarMultimodoDialog ejecutan onCancelar fallback al pulsar Cerrar", () => {
    const onOpenChangeA = vi.fn();
    const onOpenChangeB = vi.fn();
    const { unmount } = render(
      <ImportarTarifasDialog open onOpenChange={onOpenChangeA} onDone={vi.fn()} />,
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Cerrar" })[0]);
    expect(onOpenChangeA).toHaveBeenCalledWith(false);
    unmount();

    render(
      <ImportarMultimodoDialog open onOpenChange={onOpenChangeB} onDone={vi.fn()} />,
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Cerrar" })[0]);
    expect(onOpenChangeB).toHaveBeenCalledWith(false);
  });
});
