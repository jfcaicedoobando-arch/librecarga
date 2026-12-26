import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { FormProvider, useForm } from "react-hook-form";
import { TabDemoras } from "../TabDemoras";
import { RutaMaritimo } from "../tabResumen/RutaPorModo";
import NuevoEmbarque from "../../routes/NuevoEmbarque";

const mocks = vi.hoisted(() => ({
  setDraft: vi.fn(),
  guardar: vi.fn(),
  docTitle: vi.fn(),
}));

vi.mock("@/hooks/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/shared")>();
  return { ...actual, useDocumentTitle: mocks.docTitle };
});
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ role: "admin" }) }));
vi.mock("@/hooks/shared/useDirtyGuard", () => ({ useDirtyGuard: () => ({ guardDialog: null }) }));
vi.mock("@/features/catalogos/hooks", () => ({ useTiposContenedor: () => ({ data: [] }) }));
vi.mock("@/features/catalogos/hooks/useTiposContenedor", () => ({ useTiposContenedor: () => ({ data: [] }) }));
vi.mock("@/features/embarques/hooks", () => ({
  useContenedoresEmbarque: () => ({
    data: [{ id: "ct-1", numero_contenedor: "MSCU1234567", tipo_contenedor: "40HC" }],
  }),
}));
vi.mock("@/features/embarques/hooks/useTabDemorasController", () => ({
  useTabDemorasController: () => ({
    rows: [{
      id: "contenedor-1", orden: 1, numero_contenedor: "TEST001", tipo_contenedor: "40HC",
      fecha_descarga: "2026-10-11", fecha_devolucion: "2026-10-13", dias_libres_override: 5,
    }],
    drafts: { "contenedor-1": { dias_libres_override: 5 } },
    savingId: null,
    setDraft: mocks.setDraft,
    guardar: mocks.guardar,
    valorActual: (row: Record<string, unknown>, field: string) => row[field],
  }),
}));
vi.mock("@/features/embarques/hooks/useNuevoEmbarquePageController", () => ({
  useNuevoEmbarquePageController: () => ({
    w: {
      methods: useForm(),
      cotizacionVinculada: null,
      cargandoCotizacion: false,
      errorCotizacion: null,
      currentStep: 1,
      setCurrentStep: vi.fn(),
      handleNext: vi.fn(),
      handleBack: vi.fn(),
      isSubmitting: false,
    },
    draftDetectado: null,
    banderaBorrador: false,
    conflictoExterno: false,
    descartarConflicto: vi.fn(),
    handleRestore: vi.fn(),
    handleDiscard: vi.fn(),
    handleFinishConLimpieza: vi.fn(),
  }),
}));
vi.mock("@/features/embarques/components/EmbarqueWizardLayout", () => ({
  EmbarqueWizardLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/features/embarques/components/NuevoEmbarquePasos", () => ({
  NuevoEmbarquePasos: () => <div>Pasos</div>,
}));

function TestWrap({ children }: { children: React.ReactNode }) {
  const m = useForm();
  return <FormProvider {...m}><MemoryRouter>{children}</MemoryRouter></FormProvider>;
}

describe("Ronda 7 · cobertura embarques", () => {
  it("TabDemoras permite editar días libres y guardar el borrador del contenedor", () => {
    render(<TestWrap><TabDemoras embarqueId="emb-1" canEdit /></TestWrap>);
    const dias = screen.getByRole("spinbutton", { name: "Días libres, contenedor TEST001" });
    fireEvent.change(dias, { target: { value: "7" } });
    fireEvent.change(dias, { target: { value: "" } });
    expect(mocks.setDraft).toHaveBeenCalledWith("contenedor-1", { dias_libres_override: 7 });
    expect(mocks.setDraft).toHaveBeenCalledWith("contenedor-1", { dias_libres_override: null });
    fireEvent.click(screen.getByRole("button", { name: "Guardar demoras, contenedor TEST001" }));
    expect(mocks.guardar).toHaveBeenCalledWith("contenedor-1");
  });

  it("RutaMaritimo muestra el número de contenedor único con font-mono", () => {
    render(
      <RutaMaritimo
        e={{ id: "emb-1", tipo_contenedor: "40HC", puerto_origen: "CNSHA", puerto_destino: "MXZLO" } as never}
      />,
    );
    expect(screen.getByText("MSCU1234567")).toHaveClass("font-mono");
  });

  it("NuevoEmbarque establece el título del documento al montarse", () => {
    render(<MemoryRouter><NuevoEmbarque /></MemoryRouter>);
    expect(mocks.docTitle).toHaveBeenCalledWith("Nuevo embarque");
  });
});
