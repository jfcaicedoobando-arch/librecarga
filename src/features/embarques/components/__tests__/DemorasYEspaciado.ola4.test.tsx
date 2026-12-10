import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { DetailTabLabel } from "@/components/shared/DetailTabLabel";
import { avanceDemoras } from "../../domain/demorasBandeja";
import { getCierreCheckMeta } from "../../utils/cierreCheckMeta";
import { TabDemoras } from "../TabDemoras";
import DemorasPendientes from "../../routes/DemorasPendientes";

vi.mock("@/features/embarques/hooks/useTabDemorasController", () => ({
  useTabDemorasController: () => ({
    rows: [
      {
        id: "c1", orden: 1, numero_contenedor: "ALCU2610066", tipo_contenedor: "40HC",
        fecha_descarga: null, fecha_devolucion: null, dias_libres_override: null,
      },
    ],
    isLoading: false, isError: false, isFetching: false, refetch: vi.fn(),
    drafts: {}, savingId: null, setDraft: vi.fn(), valorActual: () => null, guardar: vi.fn(),
  }),
}));
vi.mock("@/features/catalogos/hooks", () => ({ useTiposContenedor: () => ({ data: [] }) }));
vi.mock("@/hooks/shared/useDirtyGuard", () => ({ useDirtyGuard: () => ({ guardDialog: null }) }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ isAdmin: true }) }));
vi.mock("../../hooks/useDemorasBandeja", () => ({
  useDemorasBandeja: () => ({
    query: { data: [], isLoading: false, isError: false, isSuccess: true },
    resumen: { data: avanceDemoras([]), error: null, isSuccess: true },
    mutation: { isPending: false, mutate: vi.fn() },
  }),
}));

describe("Embarques UI polish (Ola 4)", () => {
  it("corrige fechas de la cronología y separa contenedor y tipo con punto medio", () => {
    const { container } = render(
      <MemoryRouter><TabDemoras embarqueId="emb-1" canEdit /></MemoryRouter>,
    );
    expect(screen.getByText(/fechas de la cronología del embarque/i)).toBeVisible();
    expect(container.textContent).toContain("ALCU2610066 · 40HC");
  });

  it("separa etiqueta y contador en DetailTabLabel como Cierre 6", () => {
    const { container } = render(<DetailTabLabel count={6} tone="warning">Cierre</DetailTabLabel>);
    expect(container.textContent).toBe("Cierre 6");
  });

  it("enlaza los checks de facturación del cierre a la pestaña Proforma", () => {
    for (const regla of ["cxc_cobrada", "venta_conceptos_facturados", "rep_pendientes", "rep_timbrados"]) {
      const meta = getCierreCheckMeta(regla);
      expect(meta.ctaLabel, regla).toBe("Ir a Proforma");
      expect(meta.ruta!("emb-1"), regla).toContain("tab=facturacion");
    }
    expect(getCierreCheckMeta("rep_timbrados").ruta!("emb-1")).toContain("focus=cxc");
  });

  it("establece el título del documento en DemorasPendientes", () => {
    render(<MemoryRouter><DemorasPendientes /></MemoryRouter>);
    expect(document.title).toContain("Demoras por autorizar");
    expect(screen.getByText("Avance de revisión")).toBeVisible();
  });
});
