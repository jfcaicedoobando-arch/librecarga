/** @vitest-environment jsdom */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { CerrarFacturaSinPagoDialog } from "../CerrarFacturaSinPagoDialog";
import { CancelarFacturaProveedorDialog } from "../CancelarFacturaProveedorDialog";
import type { FacturaCxP } from "@/features/cxp/services";

afterEach(cleanup);

function makeFactura(id: string): FacturaCxP {
  return {
    id,
    folio_interno: `CXP-${id}`,
    folio_proveedor: `F-${id}`,
    proveedor_nombre: "Prov Test",
    moneda: "MXN",
    subtotal: 100,
    iva: 16,
    total: 116,
    saldo: 116,
    pagado: 0,
    estado: "Aprobada",
    estado_aprobacion: "aprobada",
    fecha_emision: "2026-01-01",
    fecha_vencimiento: "2026-02-01",
  } as unknown as FacturaCxP;
}

describe("FIN-H6: reset de confirmación tipada al cambiar factura u open", () => {
  it("CerrarFacturaSinPagoDialog limpia comentario y confirmText al cambiar de factura", () => {
    const { rerender } = render(
      <CerrarFacturaSinPagoDialog
        factura={makeFactura("f1")}
        open={true}
        onOpenChange={vi.fn()}
        isPending={false}
        onConfirm={vi.fn()}
      />,
    );
    const confirmInput = screen.getByLabelText(/CERRAR/) as HTMLInputElement;
    const comentarioInput = screen.getByLabelText(/Comentario adicional/) as HTMLTextAreaElement;
    fireEvent.change(confirmInput, { target: { value: "CERRAR" } });
    fireEvent.change(comentarioInput, { target: { value: "nota previa" } });
    expect(confirmInput.value).toBe("CERRAR");
    expect(comentarioInput.value).toBe("nota previa");

    rerender(
      <CerrarFacturaSinPagoDialog
        factura={makeFactura("f2")}
        open={true}
        onOpenChange={vi.fn()}
        isPending={false}
        onConfirm={vi.fn()}
      />,
    );
    expect((screen.getByLabelText(/CERRAR/) as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText(/Comentario adicional/) as HTMLTextAreaElement).value).toBe("");
  });

  it("CancelarFacturaProveedorDialog limpia motivo y confirmText al cambiar de factura", () => {
    const { rerender } = render(
      <CancelarFacturaProveedorDialog
        factura={makeFactura("f1")}
        open={true}
        onOpenChange={vi.fn()}
        isPending={false}
        onConfirm={vi.fn()}
      />,
    );
    const motivoInput = screen.getByLabelText(/Motivo de cancelación/) as HTMLTextAreaElement;
    const confirmInput = screen.getByLabelText(/CANCELAR/) as HTMLInputElement;
    fireEvent.change(motivoInput, { target: { value: "error previo" } });
    fireEvent.change(confirmInput, { target: { value: "CANCELAR" } });
    expect(motivoInput.value).toBe("error previo");
    expect(confirmInput.value).toBe("CANCELAR");

    rerender(
      <CancelarFacturaProveedorDialog
        factura={makeFactura("f2")}
        open={true}
        onOpenChange={vi.fn()}
        isPending={false}
        onConfirm={vi.fn()}
      />,
    );
    expect((screen.getByLabelText(/Motivo de cancelación/) as HTMLTextAreaElement).value).toBe("");
    expect((screen.getByLabelText(/CANCELAR/) as HTMLInputElement).value).toBe("");
  });
});
