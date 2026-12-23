import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FILTROS_LIBRO_PAGOS_INICIALES } from "@/features/tesoreria/domain/libroPagos";
import type { CuentaBancaria } from "@/features/tesoreria/services";
import { EstadoCuentaToolbar } from "../EstadoCuentaToolbar";
import { LibroPagosToolbar } from "../LibroPagosToolbar";
import { MovimientoManualDialog } from "../MovimientoManualDialog";
import { DialogTraspasoCuentas } from "../DialogTraspasoCuentas";
import { EjecutarPagoDialog } from "../EjecutarPagoDialog";

const registrar = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/shared/useOrgFilter", () => ({ useOrgFilter: () => ({ organizationId: "org-demo", orgListo: true }) }));
vi.mock("@/features/tesoreria/hooks/useTesoreriaCuentas", () => ({ useSaldosCuentas: () => ({ data: [], isLoading: false }) }));
vi.mock("@/features/tesoreria/hooks/useTraspasos", () => ({
  useRegistrarTraspaso: () => ({ mutate: registrar, isPending: false }),
}));
vi.mock("@/features/catalogos/hooks/useTcDofPorFecha", () => ({ useTcDofPorFecha: () => ({ data: null }) }));

const cuenta: CuentaBancaria = {
  id: "principal", organization_id: "org-demo", alias: "Fletes", banco: "BBVA", moneda: "MXN",
  numero_cuenta: "1234567012", clabe: "", notas: "", activa: true,
  saldo_inicial: 1000, fecha_saldo_inicial: "2025-01-01",
  created_at: "2025-01-01T00:00:00Z", updated_at: "2025-01-01T00:00:00Z", deleted_at: null, deleted_by: null,
};
const cuentas = [cuenta, { ...cuenta, id: "segunda", numero_cuenta: "1234567056" }];
const etiqueta = "Fletes — BBVA · •7012 (MXN)";
const otra = "Fletes — BBVA · •7056 (MXN)";
const rango = { desde: "2025-01-01", hasta: "2025-01-31" };
const abrir = (label: string) =>
  fireEvent.keyDown(screen.getByRole("combobox", { name: label }), { key: "Enter" });
async function elegir(label: string, name: string) {
  abrir(label);
  const opcion = await screen.findByRole("option", { name });
  expect(document.body).not.toHaveTextContent("12345670");
  fireEvent.click(opcion);
}

describe("Dos cuentas de igual alias y moneda", () => {
  it("distingue la fuente del estado de cuenta y cambia sólo al identificador seleccionado", async () => {
    const cambiar = vi.fn();
    render(<EstadoCuentaToolbar cuentas={cuentas} cuentaId={cuenta.id} onCuentaChange={cambiar}
      rango={rango} onRangoChange={vi.fn()} texto="" onTextoChange={vi.fn()} tipo="todos" onTipoChange={vi.fn()} />);
    expect(screen.getByLabelText("Cuenta bancaria")).toHaveTextContent(etiqueta);
    await elegir("Cuenta bancaria", otra);
    expect(cambiar).toHaveBeenCalledWith("segunda");
  });

  it("respeta el identificador de conciliación y la moneda única en los filtros del libro", async () => {
    const cambiar = vi.fn();
    render(<LibroPagosToolbar cuentas={[{ id: cuenta.id, alias: etiqueta, moneda: "MXN" }]}
      monedas={["MXN"]} metodos={["Transferencia"]} rango={rango} onRangoChange={vi.fn()}
      filtros={{ ...FILTROS_LIBRO_PAGOS_INICIALES, cuentaId: cuenta.id }} onFiltrosChange={cambiar} />);
    const panel = screen.getByText("Más filtros").closest("details")!;
    panel.open = true;
    expect(within(panel).getByLabelText("Cuenta bancaria").textContent).toBe(etiqueta);
    fireEvent.keyDown(within(panel).getByLabelText("Conciliación"), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "Registrados" }));
    expect(cambiar).toHaveBeenCalledWith({ conciliacion: "conciliados" });
  });

  it("el movimiento manual identifica la cuenta por terminación antes de guardar", async () => {
    const editar = vi.fn(), guardar = vi.fn();
    render(<MovimientoManualDialog open onOpenChange={vi.fn()} cuentas={cuentas} isPending={false}
      manualForm={{ cuentaBancariaId: cuenta.id, fecha: rango.hasta, tipo: "cargo", concepto: "Seguro",
        referencia: "", monto: 100 }} setManualField={editar} onGuardar={guardar} />);
    await elegir("Cuenta bancaria *", otra);
    expect(editar).toHaveBeenCalledWith("cuentaBancariaId", "segunda");
    expect(guardar).not.toHaveBeenCalled();
  });

  it("distingue origen y destino del traspaso sin dar por cotejados los movimientos", async () => {
    render(<DialogTraspasoCuentas open onOpenChange={vi.fn()} cuentas={cuentas} />);
    expect(screen.getByText(/Coteja ambos con los estados de cuenta/)).toBeInTheDocument();
    await elegir("Cuenta origen", etiqueta);
    expect(screen.getByLabelText("Cuenta origen")).toHaveTextContent(etiqueta);
    abrir("Cuenta destino");
    expect(await screen.findByRole("option", { name: otra })).toBeVisible();
    expect(registrar).not.toHaveBeenCalled();
  });

  it("un pago programado enseña al beneficiario y permite elegir un banco sin enviar el pago", async () => {
    const editar = vi.fn(), ejecutar = vi.fn();
    render(<EjecutarPagoDialog cuentasCompatibles={cuentas} onClose={vi.fn()} isPending={false}
      consultaCuentas={{ isLoading: false, isError: false, isFetching: false, refetch: vi.fn() }}
      facturaPago={{ id: "f", saldo: 30, total: 30, moneda: "MXN", proveedor_nombre: "Naviera de prueba",
        folio_proveedor: "QA-01", fecha_vencimiento: rango.hasta, fecha_programada_pago: rango.hasta }}
      form={{ cuentaBancariaId: "", fecha: rango.hasta, monto: 30, metodoPago: "Transferencia", referencia: "" }}
      setField={editar} onEjecutar={ejecutar} />);
    expect(screen.getByText(/Naviera de prueba/)).toHaveTextContent("QA-01");
    expect(screen.getByRole("button", { name: "Registrar pago" })).toBeDisabled();
    await elegir("Cuenta bancaria *", otra);
    expect(editar).toHaveBeenCalledWith("cuentaBancariaId", "segunda");
    expect(ejecutar).not.toHaveBeenCalled();
  });
});
