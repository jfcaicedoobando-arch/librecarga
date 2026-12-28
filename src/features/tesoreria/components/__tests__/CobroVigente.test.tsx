import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { cobroDeDetalle, identificarCobros, notaCobro } from "../../domain/cobroVigente";
import { filtrarMovimientos } from "../../domain/estadoCuenta";
import { useEstadoCuenta } from "../../hooks/useEstadoCuenta";
import { useApuntesHistorialBancario } from "../../hooks/useRevisionMes";
import { ConceptoCobro, NotaPago } from "../ConceptoCobro";
import { HistorialBancario } from "../HistorialBancario";
import { CobroEnTesoreria } from "../CobroEnTesoreria";

const h = vi.hoisted(() => ({
  org: "empresa", role: "contador", libro: vi.fn(), auxiliar: vi.fn(), cuentas: vi.fn(),
}));
vi.mock("@/hooks/shared/useAutorEvento", () => ({ useAutorEvento: () => "Tesorería" }));
vi.mock("@/hooks/shared/useOrgFilter", () => ({ useOrgFilter: () => ({ organizationId: h.org, orgListo: !!h.org }) }));
vi.mock("@/lib/auth/authOperationScope", () => ({ captureAuthDataScope: () => ({
  organizationId: h.org, userId: "u", generation: 1, assertCurrent: vi.fn(),
}) }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ role: h.role }) }));
vi.mock("../../hooks/useTesoreriaCuentas", () => ({ useCuentasBancarias: h.cuentas }));
vi.mock("../../services/estadoCuenta", () => ({ fetchEstadoCuentaBancario: h.auxiliar }));
vi.mock("../../services/libroPagos", () => ({ fetchLibroPagos: h.libro }));
vi.mock("@/features/facturacion", () => ({ AntecedenteCobro: () => <p>Historial verificado</p> }));
vi.mock("../DetallePagoSheet", () => ({ DetallePagoSheet: ({ ref_pago, onOpenChange }: {
  ref_pago: { tipo: string; id: string }; onOpenChange: (abierto: boolean) => void;
}) => <button onClick={() => onOpenChange(false)}>{ref_pago.tipo} · {ref_pago.id}</button> }));

const anterior = "11111111-2222-4333-8444-555555555555";
const notas = `Soporte [Reasignado desde pago ${anterior}]`;
const fecha = "2026-08-12";
const concepto = "Cobro factura F1026 — Cliente anterior";
const movimiento = {
  id: "mov", concepto, fecha, referencia: "REF-1", abono: 120, cargo: 0, saldo_corrido: 125,
  pago_factura_id: "p", estado_conciliacion: "Conciliado", pago_proveedor_id: null, anticipo_proveedor_id: null,
  pago_proveedor_lote_id: null, cuenta_bancaria_id: "cta", cuenta_alias: "Banco 1", cuenta_banco: null,
  conciliado_por: null, conciliado_at: null, saldo: null,
};
const estado = {
  movimientos: [movimiento], cuenta_id: "cta", alias: "Banco 1", banco: "Banco", moneda: "MXN",
  desde: fecha, desde_solicitado: fecha, hasta: fecha, saldo_inicial: 5, saldo_final: 125, total_entradas: 120,
  total_salidas: 0, cobertura_historica: "completa" as const, movimientos_previos_corte: 0, fecha_saldo_inicial: null,
};
const pago = {
  id: "p", tipo: "cobro" as const, cuenta_bancaria_id: "cta", movimiento_id: "mov", fecha,
  documento_folio: "F1035", documento_id: "f", contraparte: "Comercializadora León", monto: 120,
  lote_id: null, notas, moneda: "MXN", conciliado: true, es_ajuste: false, es_anticipo_aplicado: false,
  contraparte_id: null, tipo_cambio: null, monto_mxn: 120, metodo_pago: "03", referencia: null, cuenta_alias: null,
  cuenta_banco: null, embarque_id: null, diferencia_cambiaria_mxn: 0, estado_rep: "Timbrado", folio_rep: null,
  created_at: null, created_by: null, estado: null, saldo_disponible: null,
};
const aplicacion = {
  pago_id: pago.id, documento_id: "f", documento_tipo: "cliente" as const, folio: "F1035", folio_proveedor: null,
  embarque_id: null, moneda: "MXN", monto_aplicado: 120, total: 120, pagado: 120, fecha_aplicacion: fecha,
};
const detalle = { pago, movimiento, tipo: pago.tipo, aplicaciones: [aplicacion] };

beforeEach(() => {
  h.org = "empresa";
  h.role = "contador";
  h.cuentas.mockReset().mockReturnValue({ isSuccess: true, data: [{ id: "cta", alias: "Banco 1", organization_id: h.org }] });
  h.auxiliar.mockReset().mockResolvedValue(estado);
  h.libro.mockReset().mockResolvedValue({ pagos: [pago] });
});

it("busca por ambos folios, referencia y cliente sin alterar el apunte ni su saldo", () => {
  const { movimientos } = identificarCobros(estado, [pago]);
  expect(movimientos[0].cobroVigente).toEqual(cobroDeDetalle(detalle));
  for (const texto of ["F1035", "F1026", "ref-1", "leon", "cliente anterior"]) {
    expect(filtrarMovimientos(movimientos, { tipo: "entradas", texto })).toEqual([expect.objectContaining(movimiento)]);
  }
  expect(movimiento).not.toHaveProperty("cobroVigente");
  expect(identificarCobros(estado, [{ ...pago, notas: null }]).movimientos[0].cobroVigente?.anterior).toBeUndefined();
  expect(notaCobro("otra [Reasignado desde pago incorrecto]").texto).toContain("incorrecto");
});

it("no infiere por importe ni atribuye lotes, múltiples aplicaciones o pagos contradictorios", () => {
  for (const grupo of [[pago, pago], [pago, { ...pago, id: "otro" }], [{ ...pago, movimiento_id: null }],
    [{ ...pago, lote_id: "l" }], [{ ...pago, cuenta_bancaria_id: "otra" }], [{ ...pago, estado_rep: "Cancelado" }],
    [{ ...pago, tipo: "pago" as const }], [{ ...pago, moneda: "USD" }]]) {
    expect(identificarCobros(estado, grupo).movimientos[0]).toBe(movimiento);
  }
  expect(cobroDeDetalle({ ...detalle, aplicaciones: [aplicacion, aplicacion] })).toBeUndefined();
  expect(cobroDeDetalle({ ...detalle, pago: { ...pago, lote_id: "l" } })).toBeUndefined();
  expect(cobroDeDetalle({ ...detalle, movimiento: null })).toBeUndefined();
});

it("revisa el cobro de la cuenta activa y conserva el concepto si el libro falla", async () => {
  const client = new QueryClient();
  const { result, rerender } = renderHook((id: string) => useApuntesHistorialBancario(id, fecha, fecha), {
    initialProps: "otra",
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await waitFor(() => expect(result.current.data).toEqual([]));
  expect(h.libro).not.toHaveBeenCalled();
  rerender("cta");
  await waitFor(() => expect(result.current.data?.[0].cobroVigente?.folio).toBe("F1035"));
  expect(h.libro).toHaveBeenCalledWith(fecha, fecha, "empresa");
  h.libro.mockRejectedValueOnce(new Error("Libro no disponible"));
  await result.current.refetch();
  await waitFor(() => expect(result.current.data).toEqual([movimiento]));
});

it("carga el libro una vez por periodo y separa organizaciones incluso si el servidor del libro falla", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result, rerender } = renderHook(() => useEstadoCuenta("cta", fecha, fecha), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await waitFor(() => expect(result.current.data?.movimientos[0].cobroVigente?.folio).toBe("F1035"));
  expect(h.libro).toHaveBeenCalledExactlyOnceWith(fecha, fecha, "empresa");
  h.org = "";
  rerender();
  expect(result.current.data).toBeUndefined();
  h.org = "otra";
  h.libro.mockRejectedValueOnce(new Error("Libro no disponible"));
  rerender();
  await waitFor(() => expect(result.current.errorCobros).toBe(true));
  expect(result.current.data?.movimientos[0]).toEqual(movimiento);
  expect(h.auxiliar).toHaveBeenCalledTimes(2);
});

it("reserva el identificador para la bitácora y consulta el historial solo al desplegarlo", async () => {
  render(<><ConceptoCobro cobro={cobroDeDetalle(detalle)} concepto={concepto}>Alternativa</ConceptoCobro>
    <NotaPago notas={notas} /><NotaPago notas={notas} compacto /></>);
  expect(screen.getByText("F1035 · Comercializadora León")).toBeVisible();
  expect(screen.getByText(anterior)).not.toBeVisible();
  expect(screen.getByText("Pago reasignado")).toBeVisible();
  expect(screen.getAllByText("Soporte")).toHaveLength(2);
  fireEvent.click(screen.getByText("Ver antecedente"));
  expect(await screen.findByText("Historial verificado")).toBeVisible();
  expect(screen.getByText(/Concepto original · Cobro factura F1026/)).toBeVisible();
  expect(screen.getByText(anterior)).toBeVisible();
});

it("abre el pago exacto, distingue lotes y retira acceso al cambiar empresa o rol", () => {
  const ficha = (lote?: string) => <CobroEnTesoreria org="empresa" folio="F1035" pago="p" cuenta="cta" lote={lote} />;
  h.role = "ejecutivo_cobranza";
  const vista = render(ficha());
  expect(h.cuentas).not.toHaveBeenCalled();
  expect(screen.queryByRole("button")).toBeNull();
  h.role = "contador";
  vista.rerender(ficha());
  expect(screen.getByText("F1035 · Banco 1")).toBeVisible();
  fireEvent.click(screen.getByText("Ver cobro en Tesorería"));
  fireEvent.click(screen.getByText("cobro · p"));
  expect(screen.queryByText("cobro · p")).toBeNull();
  vista.rerender(ficha("lote"));
  fireEvent.click(screen.getByText("Ver lote en Tesorería"));
  expect(screen.getByText("lote_cobro · lote")).toBeVisible();
  h.org = "otra";
  vista.rerender(ficha("lote"));
  expect(screen.queryByText(/Banco 1/)).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
});

it("usa el folio actual en el vínculo y su historial, y mantiene el concepto original consultable", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const vinculo = { id: "link", movimiento: "mov", importe: 120, motivo: "Cotejado" };
  const registro = { ...vinculo, fecha, referencia: "", creado: "2026-08-12T16:00:00Z", autor: "usr", cobros: [], reverso: null };
  const linea = { fecha, id: "l", archivo: "estado.pdf", concepto: "Abono", referencia: "", importe: 120,
    saldo: null, ocurrencia: 1, versionLinea: "v", revision: null, historial: [registro], vinculos: [vinculo] };
  render(<QueryClientProvider client={client}>
    <HistorialBancario linea={linea} cuenta="cta" moneda="MXN" movimientos={[]} />
  </QueryClientProvider>);
  expect(await screen.findByText("F1035 · Comercializadora León")).toBeVisible();
  fireEvent.click(screen.getByText("Historial del vínculo"));
  expect(screen.getAllByText(/F1035 · Comercializadora León/)).toHaveLength(2);
  fireEvent.click(screen.getByText("Ver antecedente"));
  expect(screen.getByText(/Concepto original · Cobro factura F1026/)).toBeVisible();
  expect(h.libro).toHaveBeenCalledOnce();
});

it("enfoca solo el cobro indicado por el enlace sin abrir ni aplicar la corrección", () => {
  const origen = window.location.href;
  try {
    window.history.replaceState(null, "", "#cobro-p");
    render(<>
      <CobroEnTesoreria org="empresa" folio="F1035" pago="otro" />
      <CobroEnTesoreria org="empresa" folio="F1035" pago="p" />
    </>);
    expect(document.activeElement).toHaveAttribute("id", "cobro-p");
    window.history.replaceState(null, "", "#cobro-otro");
    fireEvent(window, new Event("hashchange"));
    expect(document.activeElement).toHaveAttribute("id", "cobro-otro");
    expect(screen.queryByRole("dialog")).toBeNull();
  } finally {
    window.history.replaceState(null, "", origen);
  }
});
