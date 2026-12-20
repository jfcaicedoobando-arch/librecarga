import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const wizardState = vi.hoisted(() => ({
  embarque: { id: "e-1", expediente: "EXP-1", estado: "Cancelado" } as { id: string; expediente: string; estado: string },
  currentStep: 2,
  validationErrors: { 2: { naviera: "Naviera requerida" } } as Record<number, Record<string, string>>,
}));

const stepDatosRutaSpy = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/shared/usePermissions", () => ({
  usePermissions: () => ({ canEdit: true, canEditCostosEmbarque: true }),
}));
vi.mock("@/hooks/shared/useVolver", () => ({ useVolver: () => vi.fn() }));
vi.mock("@/hooks/shared", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("@/lib/contexts/BreadcrumbContext", () => ({ useRegisterBreadcrumbLabel: vi.fn() }));
vi.mock("@/features/embarques/components/StepDatosGenerales", () => ({ StepDatosGenerales: () => null }));
vi.mock("@/features/embarques/components/StepCostosPrecios", () => ({ StepCostosPrecios: () => null }));
vi.mock("@/features/embarques/components/facturacion/EditarEmbarqueModales", () => ({ EditarEmbarqueModales: () => null }));
vi.mock("@/features/embarques/components/EmbarqueWizardLayout", () => ({
  EmbarqueWizardLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/features/embarques/components/StepDatosRuta", () => ({
  StepDatosRuta: (props: { errors?: Record<string, string> }) => {
    stepDatosRutaSpy(props);
    return <div data-testid="step-ruta">{props.errors?.naviera}</div>;
  },
}));
vi.mock("@/features/embarques/hooks", () => ({
  useEditarEmbarqueWizard: () => ({
    embarque: wizardState.embarque,
    isLoading: false,
    isError: false,
    errorCarga: null,
    refetch: vi.fn(),
    methods: { formState: { isDirty: false } },
    currentStep: wizardState.currentStep,
    setCurrentStep: vi.fn(),
    clientes: [],
    proveedoresDb: [],
    contactos: [],
    selectedCliente: undefined,
    handleMsdsUpload: vi.fn(),
    handleSave: vi.fn(),
    isPending: false,
    revisionFiscal: null,
    responderRevisionFiscal: vi.fn(),
    margenConfirmacion: null,
    responderMargenConfirmacion: vi.fn(),
    volverAlDetalle: vi.fn(),
    conceptosForm: {
      conceptosVenta: [], conceptosCosto: [],
      updateConceptoVenta: vi.fn(), addConceptoVenta: vi.fn(), removeConceptoVenta: vi.fn(),
      updateConceptoCosto: vi.fn(), addConceptoCosto: vi.fn(), removeConceptoCosto: vi.fn(),
      subtotalVenta: 0, totalCosto: 0, utilidadEstimada: 0,
    },
    validateStep: vi.fn(),
    validationErrors: wizardState.validationErrors,
    cotizacionVinculada: null,
    cotizacionesAceptadas: [],
  }),
}));

import EditarEmbarque from "../EditarEmbarque";

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/embarques/e-1/editar"]}>
      <Routes>
        <Route path="/embarques/:id/editar" element={<EditarEmbarque />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  stepDatosRutaSpy.mockClear();
});

describe("EditarEmbarque (OPS-H1 / OPS-M10)", () => {
  it("bloquea la edición de embarques cancelados", () => {
    wizardState.embarque = { id: "e-1", expediente: "EXP-1", estado: "Cancelado" };
    renderPage();
    expect(screen.getByText("Embarque cancelado")).toBeInTheDocument();
    expect(screen.getByText(/está cancelado/i)).toBeInTheDocument();
    expect(screen.queryByTestId("step-ruta")).toBeNull();
  });

  it("bloquea la edición de embarques cerrados", () => {
    wizardState.embarque = { id: "e-1", expediente: "EXP-2", estado: "Cerrado" };
    renderPage();
    expect(screen.getByText("Embarque cerrado")).toBeInTheDocument();
    expect(screen.getByText(/reabrirlo desde la pestaña/i)).toBeInTheDocument();
  });

  it("pasa validationErrors[2] a StepDatosRuta", () => {
    wizardState.embarque = { id: "e-1", expediente: "EXP-3", estado: "Borrador" };
    wizardState.currentStep = 2;
    renderPage();
    expect(stepDatosRutaSpy).toHaveBeenCalledWith({ errors: { naviera: "Naviera requerida" } });
    expect(screen.getByText("Naviera requerida")).toBeInTheDocument();
  });
});
