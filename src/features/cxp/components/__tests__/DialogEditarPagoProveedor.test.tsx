import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FacturaCxP } from "@/features/cxp/services";
import type { PagoEditable } from "@/features/cxp/hooks/usePagoProveedorForm";
import { DialogEditarPagoProveedor } from "../DialogEditarPagoProveedor";

const mutateAsync = vi.fn();
const forceNullClose = vi.hoisted(() => ({ value: false }));
vi.mock("@/components/shared/formDialogCloseContext", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/components/shared/formDialogCloseContext")>();
  return { ...mod, useFormDialogCerrar: () => { const real = mod.useFormDialogCerrar(); return forceNullClose.value ? null : real; } };
});
vi.mock("@/features/cxp/hooks", () => ({
  useActualizarPagoProveedor: () => ({ mutateAsync, isPending: false }),
}));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ role: "admin" }) }));
vi.mock("../PagoProveedorBits", () => ({
  PagoFacturaHeaderInfo: () => null, CampoMontoPago: () => null, PagoSaldoRestante: () => null,
}));
vi.mock("../PagoImpactoPreview", () => ({ PagoImpactoPreview: () => null }));
vi.mock("../PagoProveedorDiferenciaField", () => ({ PagoProveedorDiferenciaField: () => null }));
vi.mock("@/features/cxp/hooks/usePagoProveedorForm", () => ({
  usePagoProveedorForm: () => {
    const [fecha, setFecha] = useState("2026-10-20");
    return {
      fecha, setFecha, metodo: "Transferencia", setMetodo: vi.fn(),
      metodosDisponibles: ["Transferencia"], monto: "100", setMonto: vi.fn(), montoNum: 100,
      moneda: "MXN", setMoneda: vi.fn(), tc: "", setTc: vi.fn(), showTc: false,
      saldoRestante: 0, excede: false, esUsdPagadoEnMxn: false, soportaDiferenciaCambiaria: false,
      diffMxn: "", setDiffMxn: vi.fn(), referencia: "", setReferencia: vi.fn(),
      notas: "", setNotas: vi.fn(), montoEnMonedaFactura: 100, bloqueadoPorTc: false,
      cuentas: [], cuentasCargando: false, cuentasError: false, reintentarCuentas: vi.fn(),
      cuentaId: "c1", setCuentaId: vi.fn(), requiereCuenta: true, cuentaBancariaIdEnvio: "c1",
      diferenciaCambiariaEnvio: null, validacion: { error: null, campoError: null, avisos: [] },
      impacto: null,
    };
  },
}));

afterEach(() => { cleanup(); mutateAsync.mockReset(); });

describe("DialogEditarPagoProveedor", () => {
  it("deshabilita Guardar cambios si la fecha de pago es inválida", () => {
    const factura = { id: "f1", moneda: "MXN", saldo: 100, total: 100, proveedor_nombre: "Prov" } as FacturaCxP;
    const pago = { id: "pg1", fecha_pago: "2026-10-20", monto: 100, moneda: "MXN", metodo_pago: "Transferencia" } as PagoEditable;
    render(<MemoryRouter><DialogEditarPagoProveedor open onOpenChange={vi.fn()} factura={factura} pago={pago} /></MemoryRouter>);
    const fecha = screen.getByRole("textbox", { name: "Fecha de pago" });
    const boton = screen.getByRole("button", { name: "Guardar cambios" });
    expect(boton).toBeEnabled();
    fireEvent.change(fecha, { target: { value: "31/02/2026" } });
    fireEvent.blur(fecha);
    expect(boton).toBeDisabled();
  });

  it("DialogEditarPagoProveedor cierra con Cancelar mediante fallback sin contexto", () => {
    const onOpenChange = vi.fn();
    const factura = { id: "f1", moneda: "MXN", saldo: 100, total: 100, proveedor_nombre: "Prov" } as FacturaCxP;
    const pago = { id: "pg1", fecha_pago: "2026-10-20", monto: 100, moneda: "MXN", metodo_pago: "Transferencia" } as PagoEditable;
    forceNullClose.value = true;
    try {
      render(<MemoryRouter><DialogEditarPagoProveedor open onOpenChange={onOpenChange} factura={factura} pago={pago} /></MemoryRouter>);
      fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    } finally {
      forceNullClose.value = false;
    }
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
