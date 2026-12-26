import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FormDialogCloseContext } from "@/components/shared/formDialogCloseContext";
import { ProformaDialogFooter } from "../ProformaDialogFooter";
import type { useDialogGenerarProformaController } from "../../../hooks/useDialogGenerarProformaController";

type Controller = ReturnType<typeof useDialogGenerarProformaController>;

function makeController(overrides: Partial<Controller> = {}): Controller {
  return {
    paso: "seleccion",
    setPaso: vi.fn(),
    totalSeleccionados: 1,
    pendientesIva: [],
    creada: null,
    isPending: false,
    handleConfirmar: vi.fn(),
    ...overrides,
  } as unknown as Controller;
}

describe("ProformaDialogFooter", () => {
  it("ProformaDialogFooter usa el cierre guardado del shell en seleccion", () => {
    const onClose = vi.fn();
    const cerrarGuardado = vi.fn();
    render(
      <FormDialogCloseContext.Provider value={cerrarGuardado}>
        <ProformaDialogFooter c={makeController({ paso: "seleccion" })} onClose={onClose} />
      </FormDialogCloseContext.Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(cerrarGuardado).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("ProformaDialogFooter conserva Volver en confirmacion antes de crear", () => {
    const setPaso = vi.fn();
    const onClose = vi.fn();
    const cerrarGuardado = vi.fn();
    render(
      <FormDialogCloseContext.Provider value={cerrarGuardado}>
        <ProformaDialogFooter
          c={makeController({ paso: "confirmacion", creada: null, setPaso })}
          onClose={onClose}
        />
      </FormDialogCloseContext.Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Volver" }));
    expect(setPaso).toHaveBeenCalledWith("seleccion");
    expect(cerrarGuardado).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("ProformaDialogFooter usa el cierre guardado en Cerrar cuando la proforma ya fue creada", () => {
    const onClose = vi.fn();
    const cerrarGuardado = vi.fn();
    render(
      <FormDialogCloseContext.Provider value={cerrarGuardado}>
        <ProformaDialogFooter
          c={makeController({
            paso: "confirmacion",
            creada: { proforma: { numero: "PF-1" } } as unknown as Controller["creada"],
          })}
          onClose={onClose}
        />
      </FormDialogCloseContext.Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }));
    expect(cerrarGuardado).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });
});
