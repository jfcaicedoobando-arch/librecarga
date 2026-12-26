import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DialogRefacturarReceptor } from "../DialogRefacturarReceptor";

const cerrarMutate = vi.fn();
const wizardMock = vi.fn();

vi.mock("@/features/facturacion/hooks/useRefacturarWizard", () => ({
  useRefacturarWizard: (...args: unknown[]) => wizardMock(...args),
}));
vi.mock("../RefacturarPasoActual", () => ({ RefacturarPasoActual: () => <div>Paso actual</div> }));
vi.mock("../RefacturacionPreviewPaso", () => ({ RefacturacionPreviewPaso: () => null }));
vi.mock("../RefacturacionTrazabilidadCard", () => ({ RefacturacionTrazabilidadCard: () => <div>Trazabilidad</div> }));

function makeWizard(cerrar = cerrarMutate) {
  return {
    s: {
      paso: 2,
      original: { numero: "F-100" },
      caso: { id: "caso-1" },
      setPaso: vi.fn(),
      cerrar: { mutate: cerrar, isPending: false },
    },
    isDirty: false,
    accionPendiente: false,
    bloqueo: null,
    aviso: null,
    pagos: [],
    yaReasignado: false,
    handleContinuar: vi.fn(),
  };
}

describe("DialogRefacturarReceptor · confirmación de cancelación", () => {
  it("DialogRefacturarReceptor pide confirmación destructiva antes de cancelar caso y cierra al confirmar", () => {
    const onOpenChange = vi.fn();
    cerrarMutate.mockImplementation((_cancelado: boolean, opts?: { onSuccess?: () => void }) => {
      opts?.onSuccess?.();
    });
    wizardMock.mockReturnValue(makeWizard());

    render(<DialogRefacturarReceptor facturaId="fac-1" open onOpenChange={onOpenChange} />);

    const summary = screen.getByText(/Trazabilidad del caso/i);
    expect(summary).toHaveClass("min-h-11", "focus-visible:ring-2");

    fireEvent.click(screen.getByRole("button", { name: "Cancelar caso" }));
    expect(cerrarMutate).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(screen.getByText("¿Cancelar caso de refacturación?")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Sí, cancelar caso" }));
    expect(cerrarMutate).toHaveBeenCalledWith(true, expect.objectContaining({ onSuccess: expect.any(Function) }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("DialogRefacturarReceptor conserva el caso si el usuario elige mantenerlo", () => {
    const onOpenChange = vi.fn();
    cerrarMutate.mockClear();
    wizardMock.mockReturnValue(makeWizard());

    render(<DialogRefacturarReceptor facturaId="fac-1" open onOpenChange={onOpenChange} />);

    fireEvent.click(screen.getByRole("button", { name: "Cancelar caso" }));
    fireEvent.click(screen.getByRole("button", { name: "Mantener caso" }));
    expect(cerrarMutate).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});
