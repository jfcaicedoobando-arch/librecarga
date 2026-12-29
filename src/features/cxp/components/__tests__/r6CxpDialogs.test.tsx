import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type { FacturaCxP } from "@/features/cxp/services";
import type { CxpAgingRow } from "@/features/cxp/services/cxpAging";
import { DialogEditarFacturaProveedor } from "../DialogEditarFacturaProveedor";
import { AgingDrillDownDialog } from "../AgingDrillDownDialog";
import { PagoProveedorFormBody } from "../PagoProveedorFormBody";
import type { CuentaBancaria } from "@/features/tesoreria";

const state = vi.hoisted(() => ({
  isErrorRow: false, hayCambios: false,
  tableProps: null as null | {
    columns: Array<{ id?: string; meta?: { align?: string }; cell?: (ctx: { row: { original: FacturaCxP } }) => React.ReactNode }>;
    getRowHref?: (f: FacturaCxP) => string | null;
    getRowAriaLabel?: (f: FacturaCxP) => string;
  },
}));

vi.mock("@/features/presupuesto/hooks", () => ({ usePresupuestoCategorias: () => ({ data: [] }) }));
vi.mock("@/features/cxp/hooks", () => ({
  useEditarFacturaProveedorForm: () => ({
    values: state.isErrorRow ? null : { moneda: "MXN", subtotal: "100", iva: "16", retenciones: "0" },
    total: 116, hayCambios: state.hayCambios, isPending: false, isLoadingRow: false,
    isErrorRow: state.isErrorRow, submit: vi.fn(), handleChange: vi.fn(), handleProveedor: vi.fn(),
    errors: {}, tcOrigen: "vacio", tcFechaAplicada: "", obtenerDofManual: vi.fn(), dofLoading: false,
  }),
  useFacturasCxP: () => ({
    data: [{
      id: "fac-99", folio_proveedor: "FP-99", folio_interno: "INT-99", moneda: "MXN",
      saldo: 50, dias_vencido: 0, fecha_emision: "2026-10-01", fecha_vencimiento: "2026-11-01",
    }],
    isLoading: false, isError: false, isFetching: false, refetch: vi.fn(),
  }),
}));
vi.mock("../FacturaProveedorFormFields", () => ({ FacturaProveedorFormFields: () => null }));
vi.mock("../AgingDrillDownDialog.parts", () => ({ AgingKpiRow: () => null, FacturaAgingCard: () => null }));
vi.mock("@/components/shared/AgingActionBar", () => ({ AgingActionBar: () => null }));
vi.mock("@/components/shared/dataTable/ResponsiveDataTable", () => ({
  ResponsiveDataTable: (props: typeof state.tableProps) => {
    state.tableProps = props;
    return <div data-testid="aging-table" />;
  },
}));
vi.mock("../PagoProveedorBits", () => ({ CampoMontoPago: () => null, PagoSaldoRestante: () => null }));
vi.mock("../PagoImpactoPreview", () => ({ PagoImpactoPreview: () => null }));
vi.mock("../PagoProveedorCuentaField", () => ({ PagoProveedorCuentaField: () => null }));
vi.mock("../PagoProveedorDiferenciaField", () => ({ PagoProveedorDiferenciaField: () => null }));

describe("R6 CxP diálogos Alert y AgingDrillDownDialog", () => {
  it("DialogEditarFacturaProveedor muestra Alert warning/info/destructive según el estado", () => {
    const factura = {
      id: "f1", folio_interno: "FP-1", folio_proveedor: "P-1", proveedor_nombre: "Prov",
      estado_aprobacion: "aprobada", moneda: "MXN", pagado: 10,
    } as FacturaCxP;
    state.isErrorRow = false;
    state.hayCambios = true;
    const { rerender } = render(<DialogEditarFacturaProveedor factura={factura} onOpenChange={vi.fn()} />);
    expect(screen.getAllByRole("status")).toHaveLength(2);
    expect(screen.getByText(/Importe aplicado/i)).toBeVisible();
    expect(screen.getByText(/volverá a estado/i)).toBeVisible();
    rerender(<DialogEditarFacturaProveedor factura={factura} liquidadaPorAjuste onOpenChange={vi.fn()} />);
    expect(screen.getByText(/Ajuste histórico sin salida bancaria/i)).toBeVisible();
    expect(screen.queryByText(/Importe aplicado/i)).not.toBeInTheDocument();

    state.isErrorRow = true;
    rerender(<DialogEditarFacturaProveedor factura={factura} onOpenChange={vi.fn()} />);
    expect(screen.getByRole("alert")).toHaveTextContent(/No se pudo cargar la factura/i);
  });

  it("AgingDrillDownDialog alinea saldo a la derecha, enlaza filas a la factura y usa safe-area", () => {
    const proveedor: CxpAgingRow = {
      proveedor_id: "p1", proveedor_nombre: "Prov", moneda: "MXN",
      saldo_total: 50, vigente: 50, d_1_30: 0, d_31_60: 0, d_61_90: 0, mas_90: 0, num_facturas: 1,
    };
    render(
      <MemoryRouter>
        <AgingDrillDownDialog proveedor={proveedor} open onOpenChange={vi.fn()} fechaReferencia="2026-10-03" />
      </MemoryRouter>,
    );
    const saldoCol = state.tableProps?.columns.find((c) => c.id === "saldo");
    expect(saldoCol?.meta?.align).toBe("right");
    const { container: saldoCell } = render(<>{saldoCol?.cell?.({ row: { original: { saldo: 50, moneda: "MXN" } as FacturaCxP } })}</>);
    expect(saldoCell.textContent).toContain("50");
    expect(state.tableProps?.getRowHref?.({ id: "fac-99" } as FacturaCxP)).toBe("/compras/facturas/fac-99");
    expect(state.tableProps?.getRowAriaLabel?.({ folio_proveedor: "FP-99", folio_interno: "INT-99" } as FacturaCxP)).toBe("Factura FP-99");
    expect(state.tableProps?.getRowAriaLabel?.({ folio_proveedor: "", folio_interno: "INT-99" } as FacturaCxP)).toBe("Factura INT-99");
    const footer = screen.getAllByRole("button", { name: /Cerrar/i })[0].parentElement;
    expect(footer?.className).toContain("safe-area-inset-bottom");
  });

  it.each([false, true])("PagoProveedorFormBody muestra validación y distingue el saldo actual con sobregiro=%s", (sobregiro) => {
    // SAFE-CAST: sólo se muestran la etiqueta de la cuenta y su moneda en la alerta.
    const cuenta = { id: "qa", banco: "Banco demo", alias: "Principal", moneda: "MXN" } as CuentaBancaria;
    render(
      <PagoProveedorFormBody
        factura={{ id: "f1", moneda: "MXN", proveedor_nombre: "Prov" } as FacturaCxP}
        fecha="2025-01-01" setFecha={vi.fn()} onFechaInvalidChange={vi.fn()}
        metodo="Transferencia" setMetodo={vi.fn()} metodosDisponibles={["Transferencia"]}
        monto="" setMonto={vi.fn()} moneda="MXN" setMoneda={vi.fn()}
        tc="" setTc={vi.fn()} showTc={false} tcDof={null} cargandoTcDof={false} aplicarTcDof={vi.fn()}
        saldoRestante={0} excede={false} esUsdPagadoEnMxn={false} soportaDiferenciaCambiaria={false}
        diffMxn="" setDiffMxn={vi.fn()} referencia="" setReferencia={vi.fn()}
        notas="" setNotas={vi.fn()} montoEnMonedaFactura={0} bloqueadoPorTc={false}
        cuentas={[]} cuentasCargando={false} cuentasError={false} reintentarCuentas={vi.fn()}
        cuentaId="" setCuentaId={vi.fn()} requiereCuenta={false}
        sobregiro={sobregiro} cuentaSeleccionada={sobregiro ? cuenta : null} saldoCuentaSeleccionada={sobregiro ? 15 : null}
        validacion={{ error: null, campoError: undefined, avisos: ["Verifica el CFDI"] }}
        impacto={null} cargandoSaldoProveedor={false}
      />,
    );
    const alert = screen.getByRole("status");
    expect(alert).toHaveTextContent("Revisa la factura");
    expect(alert).toHaveTextContent("Verifica el CFDI");
    if (sobregiro) {
      expect(screen.getByRole("alert")).toHaveTextContent("Saldo insuficiente");
      expect(screen.getByRole("alert")).toHaveTextContent("Se valida el saldo actual del auxiliar");
      expect(screen.getByRole("alert")).toHaveTextContent("Tesorería › Conciliación bancaria");
    } else expect(screen.queryByText(/saldo actual del auxiliar/i)).toBeNull();
  });
});
