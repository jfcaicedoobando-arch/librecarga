import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CancelarAnticipoDialog } from "../CancelarAnticipoDialog";
import type { AnticipoProveedorRow } from "../../hooks/useAnticiposProveedor";

const mutation = vi.hoisted(() => ({ mutateAsync: vi.fn(), isPending: false }));
const forceNullClose = vi.hoisted(() => ({ value: false }));
vi.mock("../../hooks/useAnticipoProveedorMutations", () => ({ useCancelarAnticipo: () => mutation }));
vi.mock("@/components/shared/formDialogCloseContext", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/components/shared/formDialogCloseContext")>();
  return { ...mod, useFormDialogCerrar: () => { const real = mod.useFormDialogCerrar(); return forceNullClose.value ? null : real; } };
});
describe("Anulación de anticipo: registro bancario vs devolución real", () => {
  it("informa qué se anula y no envía ninguna mutación al abrir", () => {
    const anticipo = { id: "anticipo-mock", proveedor_nombre: "Transportes del Norte" } as AnticipoProveedorRow;
    render(<CancelarAnticipoDialog open anticipo={anticipo} onOpenChange={vi.fn()} />);
    expect(screen.getByText(/Se anulará también su movimiento bancario en el ERP/)).toBeInTheDocument();
    expect(screen.getByText(/no devuelve dinero en el banco/)).toBeInTheDocument();
    expect(screen.getByText(/Registrar devolución/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Anular registro" })).toBeInTheDocument();
    expect(mutation.mutateAsync).not.toHaveBeenCalled();
  });

  it("cierra el diálogo al pulsar Volver sin enviar mutación (fallback sin contexto)", () => {
    const onOpenChange = vi.fn();
    const anticipo = { id: "anticipo-mock", proveedor_nombre: "Transportes del Norte" } as AnticipoProveedorRow;
    forceNullClose.value = true;
    try {
      render(<CancelarAnticipoDialog open anticipo={anticipo} onOpenChange={onOpenChange} />);
      fireEvent.click(screen.getByRole("button", { name: "Volver" }));
    } finally {
      forceNullClose.value = false;
    }
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(mutation.mutateAsync).not.toHaveBeenCalled();
  });
});
