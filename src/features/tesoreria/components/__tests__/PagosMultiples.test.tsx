import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { MovimientoBBVA } from "../../domain/conciliacionTypes";
import { buscarPagosMultiples } from "../../services/pagosMultiples";
import { sugerirCandidatosDetalle } from "../../services/sugerirCandidatos";
import { evidenciaConciliacion } from "../../domain/evidenciaConciliacion";
import { useAutoConciliarExactos } from "../../hooks/useAutoConciliarExactos";
import { PagosMultiples } from "../PagosMultiples";
import { ListaCandidatos } from "../PanelConciliacionEstados";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

// SAFE-CAST: este fixture contiene los campos de la cartola usados por el sugeridor.
const mov = { id: "mov", organization_id: "demo", fecha: "2026-11-03", cuenta_bancaria_id: "banco",
  cargo: 0, abono: 100, estado_conciliacion: "Pendiente", concepto: "SPEI Cliente Águila",
  referencia: "REF-1234" } as MovimientoBBVA;
const uno = { id: "p1", cuenta_bancaria_id: "banco", fecha_pago: mov.fecha, moneda: "MXN",
  monto: 90.01, referencia: mov.referencia, facturas: { cliente_nombre: "Cliente Aguila SA de CV", cliente_id: "a", numero: "F-1" } };
const dos = { ...uno, id: "p2", monto: 9.99, facturas: { ...uno.facturas, numero: "F-2" } };
function cobros(...filas: unknown[]) { mock.setTableResult("pagos_factura", { data: filas, error: null }); }

beforeEach(() => {
  mock.resetResults();
  mock.setTableResult("cuentas_bancarias", { data: { moneda: "MXN" }, error: null });
  cobros(uno, dos);
});

it("distingue la evidencia de cada candidato y ofrece la búsqueda múltiple sin conciliar", () => {
  const candidato = { tipo: "cxc" as const, pago_id: "p1", fecha: mov.fecha, monto: 100, moneda: "MXN",
    referencia: "REF-1234", contraparte: "Cliente Águila", factura: "FAC-20", delta_dias: 0, delta_monto: 0 };
  const conciliar = vi.fn();
  render(<ListaCandidatos movimiento={mov} candidatos={[candidato, { ...candidato, pago_id: "p2",
    referencia: "REF-9999", contraparte: "Otro cliente", factura: undefined }]} hasData isLoading={false}
    isFetching={false} isError={false} isPending={false} onRetry={vi.fn()} onIgnorar={vi.fn()} onConciliar={conciliar} />);
  expect(screen.getByText(/Referencia coincidente · Tercero en concepto · MXN · FAC-20/)).toBeVisible();
  expect(screen.getByText(/Referencia distinta · Tercero sin confirmar · MXN/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Buscar pagos múltiples" })).toBeEnabled();
  expect(conciliar).not.toHaveBeenCalled();
  expect(mock.tableCalls).toHaveLength(0);
});

it("descarta un movimiento con cargo y abono simultáneos antes de consultar pagos", async () => {
  expect(await sugerirCandidatosDetalle({ ...mov, cargo: 15 })).toEqual({ candidatos: [], truncado: false });
  expect(mock.tableCalls).toHaveLength(0);
});

it("muestra dos facturas como solo lectura al solicitarlo y acota la consulta a organización, cuenta y referencia", async () => {
  render(<PagosMultiples movimiento={mov} />);
  expect(mock.tableCalls).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "Buscar pagos múltiples" }));
  expect(await screen.findByText(/La suma coincide/)).toBeInTheDocument();
  expect(screen.getByText(/F-1/)).toBeInTheDocument();
  expect(screen.getByText(/F-2/)).toBeInTheDocument();
  expect(screen.getAllByRole("button")).toHaveLength(1);
  const consulta = mock.tableCalls.find(c => c.table === "pagos_factura");
  expect(consulta?.opArgs).toEqual(expect.arrayContaining([["organization_id", "demo"],
    ["cuenta_bancaria_id", "banco"], ["referencia", mov.referencia], ["moneda", "MXN"]]));
  expect(mock.rpcCalls).toHaveLength(0);
});

it.each([{ moneda: "USD" }, { referencia: "otra" }, { cuenta_bancaria_id: null },
  { facturas: { ...dos.facturas, cliente_id: "otro" } }, { fecha_pago: "2026-11-02" }, { monto: 9.98 },
  { lote_id: "lote" }, { estado_rep: "Cancelado" }, { id: uno.id }, { forma_pago: "01" }])(
  "no agrupa filas incompatibles %j", async cambio => {
    cobros(uno, { ...dos, ...cambio });
    expect((await buscarPagosMultiples(mov)).pagos).toBeUndefined();
  },
);

it("no busca subconjuntos, ni agrupa pagos ya conciliados, ni inventa una referencia", async () => {
  expect((await buscarPagosMultiples({ ...mov, referencia: "SPEI" })).pagos).toBeUndefined();
  expect(mock.tableCalls).toHaveLength(0);
  cobros(uno, dos, { ...dos, id: "p3" });
  expect((await buscarPagosMultiples(mov)).aviso).toContain("difiere");
  cobros(uno, dos);
  mock.setTableResult("bbva_movimientos", { data: [{ pago_factura_id: "p1" }], error: null });
  expect((await buscarPagosMultiples(mov)).pagos).toBeUndefined();
});

it("reconoce dos pagos a proveedor y descarta anticipos aplicados", async () => {
  const cargo = { ...mov, cargo: 100, abono: 0 };
  const filas = [uno, dos].map(p => ({ ...p, es_ajuste: false,
    proveedor_facturas: { proveedor_id: "a", proveedor_nombre: "Empresa demo", folio_interno: p.facturas.numero } }));
  mock.setTableResult("pagos_proveedor", { data: filas, error: null });
  expect((await buscarPagosMultiples(cargo)).pagos).toHaveLength(2);
  mock.setTableResult("pagos_proveedor", { data: [filas[0], { ...filas[1], es_anticipo_aplicado: true }], error: null });
  expect((await buscarPagosMultiples(cargo)).pagos).toBeUndefined();
});

it("ordena por referencia y nombre sin decidir ante ambigüedad, discrepancia de referencia o diferencia de un centavo", async () => {
  const otro = { ...dos, referencia: "REF-6666", monto: 100 };
  cobros(otro, { ...uno, monto: 100 });
  const { candidatos } = await sugerirCandidatosDetalle(mov);
  expect(candidatos.map(p => p.pago_id)).toEqual(["p1", "p2"]);
  expect(evidenciaConciliacion(mov, candidatos[0])).toMatchObject({ nombre: true, referencia: "Referencia coincidente" });
  const aplicar = vi.fn();
  const { result } = renderHook(() => useAutoConciliarExactos([mov], aplicar));
  await act(() => result.current.handleConciliarExactos());
  cobros(otro);
  await act(() => result.current.handleConciliarExactos());
  cobros({ ...uno, monto: 99.99 });
  await act(() => result.current.handleConciliarExactos());
  expect(aplicar).not.toHaveBeenCalled();
});

it("muestra los dos importes y referencias al revisar y sólo asocia tras confirmar", () => {
  const pago = { tipo: "cxc" as const, pago_id: "p2", fecha: mov.fecha, monto: 100, moneda: "MXN", factura: "FAC-21",
    referencia: "REF-9999", contraparte: "Otro cliente", delta_dias: 0, delta_monto: 0 };
  const conciliar = vi.fn();
  const vista = (referencia: string) => <ListaCandidatos movimiento={mov} candidatos={[{ ...pago, referencia }]}
    hasData isLoading={false} isFetching={false} isError={false} isPending={false}
    onRetry={vi.fn()} onIgnorar={vi.fn()} onConciliar={conciliar} />;
  const { rerender } = render(vista(pago.referencia));
  const revisar = () => fireEvent.click(screen.getByRole("button", { name: "Revisar FAC-21" }));
  revisar();
  const dialogo = screen.getByRole("alertdialog");
  expect(dialogo).toHaveTextContent(mov.concepto);
  expect(dialogo).toHaveTextContent("Otro cliente · FAC-21");
  expect(dialogo).toHaveTextContent("Referencia del banco · REF-1234");
  expect(dialogo).toHaveTextContent("Referencia del pago · REF-9999");
  fireEvent.click(screen.getByRole("button", { name: "Volver" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  revisar();
  rerender(vista("REF-0001"));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(conciliar).not.toHaveBeenCalled();
  revisar();
  fireEvent.click(screen.getByRole("button", { name: "Confirmar conciliación" }));
  expect(conciliar).toHaveBeenCalledOnce();
  expect(conciliar).toHaveBeenCalledWith("cxc", "p2");
});

it("mantiene la acción directa sólo para coincidencias y distingue una referencia distinta aun con el mismo tercero", () => {
  const candidato = { tipo: "cxc" as const, pago_id: "p1", fecha: mov.fecha, monto: 100, moneda: "MXN",
    referencia: mov.referencia, contraparte: "Cliente Águila", factura: "FAC-20", delta_dias: 0, delta_monto: 0 };
  const conciliar = vi.fn();
  render(<ListaCandidatos movimiento={mov} candidatos={[candidato,
    { ...candidato, pago_id: "p2", factura: "FAC-21", referencia: "REF-9876" },
    { ...candidato, pago_id: "p3", factura: "FAC-22", referencia: "" },
    { ...candidato, pago_id: "p4", factura: "FAC-23", monto: 99.99, delta_monto: 0.01 }]}
    hasData isLoading={false} isFetching={false} isError={false} isPending={false}
    onRetry={vi.fn()} onIgnorar={vi.fn()} onConciliar={conciliar} />);
  expect(screen.getAllByRole("button", { name: /Revisar FAC/ })).toHaveLength(3);
  fireEvent.click(screen.getByRole("button", { name: "Conciliar FAC-20" }));
  expect(conciliar).toHaveBeenCalledWith("cxc", "p1");
  expect(screen.queryByRole("alertdialog")).toBeNull();
});
