import { queryKeys } from "@/lib/query";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { Bandeja, Linea } from "../../domain/evidencia";
import { CorregirLoteCobro } from "../CorregirLoteCobro";

const h = vi.hoisted(() => ({ role: "tesorero", rpc: vi.fn(), vigente: true, fallo: false }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ role: h.role }) }));
vi.mock("@/hooks/shared/useOrgFilter", () => ({ useOrgFilter: () => ({ organizationId: "empresa" }) }));
vi.mock("@/lib/auth/authOperationScope", () => ({ captureAuthOperationScope: () => ({ isCurrent: () => h.vigente }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: h.rpc } }));
vi.mock("@/features/facturacion", async () => ({
  ...await import("@/features/facturacion/services/pagoClienteLote"),
  ...await import("@/features/facturacion/hooks/invalidarFacturasYPagos"),
}));
vi.mock("../../hooks/useCobrosDelDia", () => ({ useCobrosDelDia: () => ({
  isError: h.fallo, data: [
    { id: "A", moneda: "USD", documento_folio: "QA-A", monto: 500, movimiento_id: "m", lote_id: "l" },
    { id: "B", moneda: "USD", documento_folio: "QA-B", monto: 128.50, movimiento_id: "m", lote_id: "l" },
    { id: "C", moneda: "USD", documento_folio: "Otra cuenta", monto: 80, movimiento_id: "otro", lote_id: "l2" },
    { id: "D", moneda: "MXN", documento_folio: "Otra moneda", monto: 11, movimiento_id: "m", lote_id: "l2" },
    { id: "E", moneda: "USD", documento_folio: "Cobro suelto", monto: 25, movimiento_id: "m" },
  ],
}) }));
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children, disabled }: {
    value: string; onValueChange: (id: string) => void; children: React.ReactNode; disabled: boolean;
  }) => <select value={value} disabled={disabled} onChange={e => onValueChange(e.target.value)}>
    <option value="">Selecciona</option>{children}
  </select>,
  SelectContent: ({ children }: { children: React.ReactNode }) => children,
  SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => <option value={value}>{children}</option>,
  SelectTrigger: () => null, SelectValue: () => null,
}));

const fecha = "2026-01-10";
const linea: Linea = {
  id: "linea", concepto: "Abono", fecha, referencia: "lab", archivo: "qa.pdf", ocurrencia: 1, saldo: null,
  importe: 628, versionLinea: "v1", revision: null, vinculos: [],
};
const m = { id: "m", fecha, concepto: "Lote", importe: 628.50, aplicado: 0, referencia: "lab", version: "v1" };
const datos: Bandeja = {
  moneda: "USD", cierre: null, filas: [linea], movimientos: [m, { ...m, id: "aj", concepto: "Redondeo", importe: -0.5,
    estadoConciliacion: "Ignorado", ajusteElegible: true }],
};
const vista = {
  estado: "propuesta", version: "a".repeat(64), antes: 628.50, despues: 628, diferencia: 0.50, cartera: 0,
  ajuste: 0.50, moneda: "USD", tc: 17.13, forma: "03", factura: "f2", fecha, soporte: true, verificado: true,
  facturas: [
    { id: "f1", folio: "QA-A", antes: 500, despues: 500, cotejada: true, metodo: "PPD" },
    { id: "f2", folio: "QA-B", antes: 128.50, despues: 128, cotejada: true, metodo: "PPD" },
  ],
};
function mostrar(d = datos, l = linea) {
  const cliente = new QueryClient();
  const invalidar = vi.spyOn(cliente, "invalidateQueries");
  render(<QueryClientProvider client={cliente}><CorregirLoteCobro linea={l} datos={d} cuenta="cuenta" /></QueryClientProvider>);
  return invalidar;
}
const elegir = (n: number, value: string) => fireEvent.change(screen.getAllByRole("combobox")[n], { target: { value } });
const proponer = () => fireEvent.click(screen.getByRole("button", { name: /Ver corrección/ }));
const confirmar = () => screen.getByRole("button", { name: /Confirmar corrección/ });
function preparar(opcion = "saldo", ajuste = true) {
  fireEvent.click(screen.getByText(/Corregir lote mayor/));
  elegir(0, "B");
  elegir(1, opcion);
  if (opcion !== "aclaracion") {
    if (ajuste) elegir(2, "aj");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Diferencia autorizada por el cliente" } });
  }
}
beforeEach(() => {
  h.role = "tesorero";
  h.fallo = false;
  h.vigente = true;
  h.rpc.mockReset();
});

it("omite depósitos aplicados, históricos, cerrados o sin candidato y roles de lectura", () => {
  mostrar({ ...datos, cierre: fecha });
  mostrar({ ...datos, corte: "2026-01-11" });
  mostrar(datos, { ...linea, vinculos: [{ id: "1", movimiento: "m", importe: 10, motivo: "abono" }] });
  mostrar({ ...datos, movimientos: [{ ...m, aplicado: 10 }] });
  h.fallo = true;
  mostrar();
  h.fallo = false;
  h.role = "auxiliar_contable";
  mostrar();
  expect(screen.queryByText(/Corregir lote mayor/)).toBeNull();
});

it("exige identificar la factura y autorizar el ajuste, y conserva la solicitud ante respuesta perdida", async () => {
  const invalidar = mostrar();
  h.rpc.mockResolvedValueOnce({ data: vista }).mockResolvedValueOnce({ data: null })
    .mockResolvedValueOnce({ data: { ...vista, estado: "registrado" } });
  preparar("nc");
  expect(screen.queryByText(/Otra cuenta|Otra moneda|Cobro suelto/)).toBeNull();
  expect(screen.getByText(/no emite una nota/)).toBeVisible();
  proponer();
  expect(await screen.findByText(/Vista previa/)).toBeVisible();
  expect(screen.getByText("USD -0.50")).toBeVisible();
  expect(screen.getByText("Neto bancario")).toBeVisible();
  expect(h.rpc).toHaveBeenCalledWith("banco_corregir_lote", {
    p_linea: "linea", p_movimiento: "m",
    p_datos: { accion: "previsualizar", cuenta: "cuenta", tratamiento: "nc", pago: "B", ajuste: "aj",
      motivo: "Diferencia autorizada por el cliente" },
  });
  expect(confirmar()).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(confirmar());
  expect(await screen.findByRole("alert")).toHaveTextContent(/incierto/);
  fireEvent.click(confirmar());
  expect(await screen.findByText(/Lote corregido/)).toBeVisible();
  expect(h.rpc.mock.calls[1]).toEqual(h.rpc.mock.calls[2]);
  expect(h.rpc.mock.calls[1][1].p_datos).toMatchObject({
    accion: "confirmar", solicitud: expect.any(String), version: vista.version, autorizarAjuste: true,
  });
  for (const queryKey of [queryKeys.facturas.all, queryKeys.facturas.pagos("f2"), queryKeys.tesoreria.all,
    queryKeys.cxc.all, queryKeys.bandejas.carteraPendiente]) {
    expect(invalidar).toHaveBeenCalledWith({ queryKey });
  }
});
it("bloquea la confirmación sin soporte o cotejo y reinicia la vista al editar", async () => {
  mostrar({ ...datos, movimientos: [m] });
  h.rpc.mockResolvedValueOnce({ data: { ...vista, ajuste: 0, soporte: false, verificado: false,
    facturas: vista.facturas.map(f => ({ ...f, cotejada: false })) } })
    .mockResolvedValueOnce({ data: { ...vista, ajuste: 0 } });
  preparar("saldo", false);
  proponer();
  expect(await screen.findByText(/Adjunta el desglose/)).toBeVisible();
  expect(screen.getByText(/cotejo de cada CFDI/)).toBeVisible();
  expect(confirmar()).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: /Revisar de nuevo/ }));
  proponer();
  await screen.findByText(/Vista previa/);
  expect(confirmar()).toBeEnabled();
  elegir(1, "nc");
  expect(screen.queryByText(/Vista previa/)).toBeNull();
});
it("permite quitar el ajuste especial y no ofrece un ignorado ordinario de igual importe", () => {
  mostrar({ ...datos, movimientos: [...datos.movimientos, { ...datos.movimientos[1], id: "ordinario",
    concepto: "No elegible", ajusteElegible: false }] });
  preparar();
  expect(screen.queryByText(/No elegible/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Quitar ajuste" }));
  expect(screen.getAllByRole("combobox")[2]).toHaveValue("");
  expect(h.rpc).not.toHaveBeenCalled();
});

it("mantiene en aclaración sin solicitar corrección", () => {
  mostrar();
  preparar("aclaracion");
  expect(screen.getByText(/Marca el depósito en aclaración/)).toBeVisible();
  expect(h.rpc).not.toHaveBeenCalled();
});
it("rechaza una vista obsoleta, datos incoherentes y errores sin divulgar el mensaje SQL", async () => {
  mostrar();
  h.rpc.mockResolvedValueOnce({ error: { message: "AG09_FISCAL" } })
    .mockResolvedValueOnce({ error: { message: "SQL interno" } })
    .mockResolvedValueOnce({ data: { ...vista, despues: 626 } })
    .mockResolvedValueOnce({ data: { ...vista, tc: null } });
  preparar();
  for (const mensaje of [/Contabilidad/, /No se pudo verificar/, /depósito cambió/, /tipo de cambio/]) {
    proponer();
    expect(await screen.findByRole("alert")).toHaveTextContent(mensaje);
  }
  expect(confirmar()).toBeDisabled();
});
it("descarta la respuesta si cambió la sesión", async () => {
  mostrar();
  h.rpc.mockResolvedValueOnce({ data: vista });
  preparar();
  h.vigente = false;
  proponer();
  await waitFor(() => expect(h.rpc).toHaveBeenCalledTimes(1));
  expect(screen.queryByText(/Vista previa/)).toBeNull();
});
