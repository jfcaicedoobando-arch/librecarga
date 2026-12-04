import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const controllerState = vi.hoisted(() => ({
  step: 1 as 1 | 2,
  saving: false,
  isDirty: false,
  isStep1Valid: false,
  faltantesStep1: ["Nombre comercial"],
  form: {
    origen_proveedor: "Nacional",
    banco: "",
    clabe: "",
    cuenta_bancaria: "",
    swift_bic: "",
    iban: "",
    aba_routing: "",
    banco_pais: "",
    banco_direccion: "",
    banco_intermediario: "",
    banco_intermediario_swift: "",
    beneficiario: "",
    referencia_pago: "",
  },
  setStep: vi.fn(),
  handleNext: vi.fn(),
  handleSave: vi.fn(),
  resetAndClose: vi.fn(),
}));

vi.mock("@/features/proveedor/hooks", () => ({
  useNuevoProveedorController: () => controllerState,
}));

vi.mock("@/features/proveedor/components/NuevoProveedorStep1", () => ({
  NuevoProveedorStep1: () => <div data-testid="prov-step-1">Step 1</div>,
}));

vi.mock("@/features/proveedor/components/NuevoProveedorStep2", () => ({
  NuevoProveedorStep2: ({
    mostrarErrorClabe,
    clabeRef,
  }: {
    mostrarErrorClabe: boolean;
    clabeRef: React.RefObject<HTMLInputElement | null>;
  }) => (
    <div data-testid="prov-step-2">
      <input ref={clabeRef} aria-label="clabe-mock" />
      {mostrarErrorClabe && <span>Error CLABE visible</span>}
    </div>
  ),
}));

import NuevoProveedorDialog from "@/features/proveedor/components/NuevoProveedorDialog";

describe("NuevoProveedorDialog", () => {
  beforeEach(() => {
    controllerState.step = 1;
    controllerState.saving = false;
    controllerState.isDirty = false;
    controllerState.isStep1Valid = false;
    controllerState.faltantesStep1 = ["Nombre comercial"];
    controllerState.form = {
      origen_proveedor: "Nacional",
      banco: "",
      clabe: "",
      cuenta_bancaria: "",
      swift_bic: "",
      iban: "",
      aba_routing: "",
      banco_pais: "",
      banco_direccion: "",
      banco_intermediario: "",
      banco_intermediario_swift: "",
      beneficiario: "",
      referencia_pago: "",
    };
    controllerState.setStep.mockReset();
    controllerState.handleNext.mockReset();
    controllerState.handleSave.mockReset();
    controllerState.resetAndClose.mockReset();
  });

  it("NuevoProveedorDialog en paso 1 muestra origen, faltantes y habilita Siguiente al validar", () => {
    const { rerender } = render(
      <NuevoProveedorDialog open={true} onOpenChange={vi.fn()} onSave={vi.fn()} />,
    );

    expect(screen.getByTestId("prov-step-1")).toBeInTheDocument();
    expect(screen.getByText("Nacional")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Siguiente/i })).toBeDisabled();

    controllerState.isStep1Valid = true;
    rerender(<NuevoProveedorDialog open={true} onOpenChange={vi.fn()} onSave={vi.fn()} />);
    const btnSiguiente = screen.getByRole("button", { name: /Siguiente/i });
    expect(btnSiguiente).toBeEnabled();
    fireEvent.click(btnSiguiente);
    expect(controllerState.handleNext).toHaveBeenCalledTimes(1);
  });

  it("NuevoProveedorDialog en paso 2 cambia etiqueta según datos bancarios, navega atrás y marca error CLABE al fallar validación", () => {
    controllerState.step = 2;
    controllerState.handleSave.mockImplementation((onClabeInvalida?: () => void) => {
      onClabeInvalida?.();
    });

    const { rerender } = render(
      <NuevoProveedorDialog open={true} onOpenChange={vi.fn()} onSave={vi.fn()} />,
    );

    expect(screen.getByTestId("prov-step-2")).toBeInTheDocument();
    const crearSinDatos = screen.getByRole("button", { name: "Crear sin datos bancarios" });
    fireEvent.click(crearSinDatos);
    expect(controllerState.handleSave).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Error CLABE visible")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Atrás/i }));
    expect(controllerState.setStep).toHaveBeenCalledWith(1);

    controllerState.form = { ...controllerState.form, banco: "BBVA", clabe: "012180001234567890" };
    rerender(<NuevoProveedorDialog open={true} onOpenChange={vi.fn()} onSave={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Crear proveedor" })).toBeInTheDocument();
  });
});
