import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FacturaLoteCandidata } from "@/features/cxp/services/pagoProveedorLote";
import { DialogPagoLoteProveedor } from "../DialogPagoLoteProveedor";

const submit = vi.fn();
const setFecha = vi.fn();
const forceNullClose = vi.hoisted(() => ({ value: false }));
vi.mock("@/components/shared/formDialogCloseContext", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/components/shared/formDialogCloseContext")>();
  return { ...mod, useFormDialogCerrar: () => { const real = mod.useFormDialogCerrar(); return forceNullClose.value ? null : real; } };
});
vi.mock("../../hooks/usePagoLotePreflight", () => ({
  usePagoLotePreflight: (_open: boolean, facturas: FacturaLoteCandidata[]) => ({
    facturas, pendiente: false, fallo: false, error: null, reintentar: vi.fn(),
  }),
}));
vi.mock("@/features/cxp/hooks/usePagoLoteState", () => ({
  usePagoLoteState: () => {
    const [fecha, setFechaLocal] = useState("2026-10-20");
    return {
      fecha, setFecha: (v: string) => { setFecha(v); setFechaLocal(v); }, total: "100", recalcular: vi.fn(),
      saldoTotal: 100, totalRepartido: 100, sinAsignar: 0, tcDof: null,
      tcAplicable: null, tcBloqueado: false, metodo: "Transferencia", setMetodo: vi.fn(),
      cuentaId: "c1", setCuentaId: vi.fn(),
      cuentasMoneda: [{ id: "c1", alias: "Principal", banco: "BBVA", moneda: "MXN" }],
      requiereCuenta: true, referencia: "", setReferencia: vi.fn(),
      notas: "", setNotas: vi.fn(), renglones: [], setMonto: vi.fn(),
      guardando: false, error: null, isDirty: false, submit,
    };
  },
}));

afterEach(() => { cleanup(); submit.mockReset(); setFecha.mockReset(); });

describe("DialogPagoLoteProveedor", () => {
  it("bloquea el envío cuando la fecha es inválida y permite enviar cuando es válida", () => {
    render(
      <DialogPagoLoteProveedor
        open onOpenChange={vi.fn()} proveedorId="p1" proveedorNombre="Prov"
        proveedorOrigen="Nacional" moneda="MXN" facturas={[]} onDone={vi.fn()}
      />,
    );
    const fecha = screen.getByRole("textbox", { name: "Fecha del pago" });
    const getBoton = () => screen.getByRole("button", { name: "Registrar pago en lote" });
    expect(getBoton()).toBeEnabled();
    fireEvent.change(fecha, { target: { value: "31/02/2026" } });
    fireEvent.blur(fecha);
    expect(setFecha).toHaveBeenCalledWith("");
    expect(fecha).toHaveAttribute("aria-invalid", "true");
    expect(getBoton()).toBeDisabled();
    fireEvent.change(fecha, { target: { value: "21/10/2026" } });
    fireEvent.blur(fecha);
    expect(setFecha).toHaveBeenCalledWith("2026-10-21");
    expect(getBoton()).toBeEnabled();
    fireEvent.click(getBoton());
    expect(submit).toHaveBeenCalledOnce();
  });

  it("DialogPagoLoteProveedor cierra con Cancelar mediante fallback sin contexto", () => {
    const onOpenChange = vi.fn();
    forceNullClose.value = true;
    try {
      render(
        <DialogPagoLoteProveedor
          open onOpenChange={onOpenChange} proveedorId="p1" proveedorNombre="Prov"
          proveedorOrigen="Nacional" moneda="MXN" facturas={[]} onDone={vi.fn()}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    } finally {
      forceNullClose.value = false;
    }
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
