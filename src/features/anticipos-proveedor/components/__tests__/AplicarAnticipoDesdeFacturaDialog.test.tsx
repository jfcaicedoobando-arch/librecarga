import type { ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AplicarAnticipoDesdeFacturaDialog } from "../AplicarAnticipoDesdeFacturaDialog";
import type { AnticipoProveedorRow } from "@/features/anticipos-proveedor/hooks/useAnticiposProveedor";

const hookState = vi.hoisted(() => ({
  handleOpenChange: vi.fn(),
  onSubmit: vi.fn(),
  setAnticipoId: vi.fn(),
  setMonto: vi.fn(),
  setFecha: vi.fn(),
}));

vi.mock("@/components/shared/FormDialogShell", () => ({
  FormDialogShell: ({
    open,
    title,
    description,
    footer,
    children,
  }: {
    open: boolean;
    title: ReactNode;
    description?: ReactNode;
    footer: ReactNode;
    children: ReactNode;
  }) =>
    open ? (
      <div role="dialog">
        <h2>{title}</h2>
        <p>{description}</p>
        <div>{children}</div>
        <div>{footer}</div>
      </div>
    ) : null,
}));

const anticipo = {
  id: "ant-1",
  proveedor_id: "p-1",
  proveedor_nombre: "Naviera",
  moneda: "MXN",
  monto: 1000,
  aplicado: 0,
  disponible: 1000,
  fecha_anticipo: "2026-10-01",
  estado: "disponible",
  embarque_id: "emb-1",
  embarque_expediente: "EXP-1",
} as unknown as AnticipoProveedorRow;

vi.mock("@/features/anticipos-proveedor/hooks/useAplicarAnticipoDesdeFactura", () => ({
  useAplicarAnticipoDesdeFactura: () => ({
    anticipoId: "ant-1",
    setAnticipoId: hookState.setAnticipoId,
    monto: "500",
    setMonto: hookState.setMonto,
    fecha: "2026-10-15",
    setFecha: hookState.setFecha,
    anticipo,
    anticiposOrdenados: [anticipo],
    montoNum: 500,
    tope: { tope: 1000, requiereConversion: false, sinTipoCambio: false },
    tcDof: null,
    excedeTope: false,
    desajuste: { hayDesajuste: false, mensaje: "" },
    fechaMinima: "2026-10-01",
    errorFecha: null,
    isPending: false,
    handleOpenChange: hookState.handleOpenChange,
    onSubmit: hookState.onSubmit,
  }),
}));

describe("AplicarAnticipoDesdeFacturaDialog", () => {
  beforeEach(() => vi.clearAllMocks());

  it("muestra folio, ejecuta envío y cancela vía handleOpenChange(false)", () => {
    render(
      <AplicarAnticipoDesdeFacturaDialog
        open
        onOpenChange={vi.fn()}
        facturaId="fac-1"
        folioFactura="FP-101"
        importes={{
          subtotal: 1000,
          iva: 160,
          ieps: 0,
          retenciones: 0,
          total: 1160,
          pagado: 0,
          notasCredito: 0,
          saldo: 1160,
          moneda: "MXN",
        }}
        anticipos={[anticipo]}
        facturaEmbarqueId="emb-1"
      />,
    );

    expect(screen.getByText(/Factura FP-101/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Aplicar anticipo" }));
    expect(hookState.onSubmit).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(hookState.handleOpenChange).toHaveBeenCalledWith(false);
  });
});
