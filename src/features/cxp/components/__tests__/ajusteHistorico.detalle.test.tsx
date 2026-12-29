import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { FacturaCxP } from "../../types";
import { StatusActionBar } from "../DialogDetallePagosProveedor.actionbar";
import { computeFacturaFlags } from "../DialogDetallePagosProveedor.flags";
import { FacturaProveedorHeader } from "../detalle/FacturaProveedorHeader";
import { FacturaProveedorDialogs } from "../detalle/FacturaProveedorDialogs";

vi.mock("../../hooks/useAprobarFactura", () => ({ useAprobarFactura: () => ({ isPending: false }) }));
vi.mock("../DialogDetallePagosProveedor.aprobardialogs", () => ({ AprobarRechazarDialogs: () => null }));
vi.mock("../DialogRegistrarPagoProveedor", () => ({ DialogRegistrarPagoProveedor: () => null }));
vi.mock("../EliminarFacturaCxpDialog", () => ({ EliminarFacturaCxpDialog: () => null }));
vi.mock("../CerrarFacturaSinPagoDialog", () => ({ CerrarFacturaSinPagoDialog: () => null }));
vi.mock("../CancelarFacturaProveedorDialog", () => ({ CancelarFacturaProveedorDialog: () => null }));
vi.mock("../DialogEditarFacturaProveedor", () => ({
  DialogEditarFacturaProveedor: ({ liquidadaPorAjuste }: { liquidadaPorAjuste: boolean }) =>
    <output>{liquidadaPorAjuste ? "Editar con ajuste" : "Editar con pago"}</output>,
}));

// SAFE-CAST: el encabezado sólo consume identidad, estado, fechas e importes de la factura.
const factura = {
  id: "f", folio_interno: "FP-DEMO", proveedor_nombre: "Agente demo", folio_proveedor: "DN-001",
  fecha_emision: "2026-03-01", embarque_id: "e", embarque_expediente: "EXP-001",
  estado: "Pagada", estado_aprobacion: "aprobada", estatus: "Pagada", dias_vencido: 0,
  total: 150, saldo: 0, pagado: 150, notas_credito: 0, moneda: "USD",
} as FacturaCxP;
const ajuste = {
  id: "a", es_ajuste: true, monto_en_moneda_factura: 150, cuenta_bancaria_id: null, lote_id: null,
  es_anticipo_aplicado: false, bbva_movimientos: null,
};

describe("Detalle de factura liquidada", () => {
  it("muestra el ajuste histórico en la cabecera sin ofrecer otro pago", () => {
    const acciones = <StatusActionBar factura={factura} flags={computeFacturaFlags(factura, true)}
      canEdit puedeAprobar onEditar={vi.fn()} onPagar={vi.fn()} />;
    const mostrar = (es_ajuste: boolean) => (
      <MemoryRouter><TooltipProvider>
        <FacturaProveedorHeader factura={factura} pagos={[{ ...ajuste, es_ajuste }]} actions={acciones} />
      </TooltipProvider></MemoryRouter>
    );
    const { rerender } = render(mostrar(true));
    expect(screen.getByText("Liquidada por ajuste histórico")).toBeVisible();
    expect(screen.getByText(/Sin salida bancaria/)).toBeVisible();
    expect(screen.getByRole("link", { name: "EXP-001" })).toHaveAttribute("href", "/embarques/e");
    expect(screen.getByRole("button", { name: "Más acciones" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Registrar pago" })).toBeNull();
    rerender(mostrar(false));
    expect(screen.queryByText(/Sin salida bancaria/)).toBeNull();
  });

  it.each([true, false])("distingue el origen al editar y al abrir la confirmación para eliminar con ajuste=%s", es_ajuste => {
    const eliminar = vi.fn();
    const seleccionar = vi.fn();
    // SAFE-CAST: sólo se lee isPending de las mutaciones. La prueba cancela sin confirmar.
    const acciones = {
      pagoAEliminar: "a", setPagoAEliminar: seleccionar, eliminar: { isPending: false, mutateAsync: eliminar },
      aCerrarSinPago: null, setACerrarSinPago: vi.fn(), cerrarSinPago: { isPending: false },
      openCancel: false, setOpenCancel: vi.fn(), cancelar: { isPending: false },
    } as Parameters<typeof FacturaProveedorDialogs>[0]["acciones"];
    render(<FacturaProveedorDialogs factura={factura} pagos={[{ ...ajuste, es_ajuste }]} acciones={acciones}
      editarOpen setEditarOpen={vi.fn()} pagarOpen={false} setPagarOpen={vi.fn()}
      eliminarOpen={false} setEliminarOpen={vi.fn()} eliminando={false} onConfirmEliminar={vi.fn()} />);
    const dialogo = screen.getByRole("alertdialog");
    expect(dialogo).toHaveTextContent(es_ajuste ? "el ajuste histórico" : "el pago");
    expect(dialogo).toHaveTextContent(es_ajuste ? "ajuste sin movimiento bancario" : "El pago será eliminado");
    expect(screen.getByText(es_ajuste ? "Editar con ajuste" : "Editar con pago")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(seleccionar).toHaveBeenCalledWith(null);
    expect(eliminar).not.toHaveBeenCalled();
  });
});
