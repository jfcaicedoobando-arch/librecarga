import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MovimientoBBVA, SugerenciasResultado } from "../../domain/conciliacionTypes";

const { leerCandidatos, mutar } = vi.hoisted(() => ({ leerCandidatos: vi.fn(), mutar: vi.fn() }));
const { feedback, cambiarEstado } = vi.hoisted(() => ({
  feedback: vi.fn<(opciones: { mutationFn: (id: string) => Promise<void>; successTitle: string }) => void>(),
  cambiarEstado: vi.fn(),
}));
vi.mock("@/features/tesoreria/services", () => ({
  sugerirCandidatosDetalle: leerCandidatos, esMovimientoManual: () => false, desconciliarMovimiento: cambiarEstado,
}));
vi.mock("@/lib/query", () => ({ queryKeys: { tesoreria: { candidatos: (id: string | null) => ["candidatos-h20", id] } } }));
vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/hooks/shared", () => ({ useMutationWithFeedback: feedback }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ canCapturarMovimientoBancario: false }) }));
vi.mock("@/components/shared/FormDialogShell", () => ({ FormDialogShell: () => null }));
vi.mock("@/features/tesoreria/components/DetallePagoSheet", () => ({ DetallePagoSheet: () => null }));
vi.mock("@/features/tesoreria/hooks", async () => {
  const { useSugerirCandidatos } = await import("../../hooks/useTesoreriaMovimientos");
  const mutation = () => ({ mutate: mutar, isPending: false });
  return {
    useSugerirCandidatos, useConciliarPago: mutation, useIgnorarMovimiento: mutation,
    useDesconciliar: mutation, useEliminarMovimientoManual: mutation,
  };
});

import { PanelConciliacionMovimiento } from "../PanelConciliacionMovimiento";
import { useDesconciliar } from "../../hooks/useTesoreriaMovimientos";

const movimiento: MovimientoBBVA = {
  id: "mov-ficticio", cuenta_bancaria_id: "cuenta-ficticia", organization_id: "org-ficticia",
  fecha: "2026-11-01", concepto: "Movimiento de prueba", referencia: "PRUEBA", cargo: 0, abono: 100,
  saldo: null, hash_dedupe: "prueba", origen: "estado_cuenta", estado_conciliacion: "Pendiente",
  pago_factura_id: null, pago_factura_lote_id: null, pago_proveedor_id: null,
  pago_proveedor_lote_id: null, anticipo_proveedor_id: null, traspaso_id: null,
  conciliado_at: null, conciliado_por: null, motivo_ignorar: "", importado_en: "2026-11-01T12:00:00Z",
  importado_por: null, deleted_at: null, deleted_by: null,
};
const resultado: SugerenciasResultado = {
  candidatos: [{ tipo: "cxc", pago_id: "pago-ficticio", fecha: "2026-11-01", referencia: "PRUEBA",
    monto: 100, moneda: "MXN", contraparte: "Cliente de prueba", delta_dias: 0, delta_monto: 0 }],
  truncado: false,
};
let client: QueryClient;

it("mantiene la búsqueda opcional para comisiones documentadas", async () => {
  leerCandidatos.mockResolvedValue(resultado);
  render(<QueryClientProvider client={client}>
    <PanelConciliacionMovimiento movimiento={{ ...movimiento, cargo: 4, abono: 0 }}
      onClose={vi.fn()} vinculo={{ estado: "vinculado", directo: true }} />
  </QueryClientProvider>);
  expect(screen.getByText(/Cargo directo/)).toBeVisible();
  expect(screen.queryByText(/Buscar pagos múltiples/)).toBeNull();
  expect(leerCandidatos).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Revisar asociación a un pago"));
  expect(await screen.findByText("Cliente de prueba")).toBeVisible();
  expect(screen.getByText(/Evita registrar otro pago/)).toBeVisible();
  const volver = screen.getByRole("button", { name: "Volver al cargo directo" });
  expect(volver).toHaveAttribute("aria-expanded", "true");
  fireEvent.click(volver);
  expect(screen.queryByText("Cliente de prueba")).toBeNull();
  expect(screen.getByRole("button", { name: "Revisar asociación a un pago" })).toHaveAttribute("aria-expanded", "false");
});

it("mantiene el aviso y oculta el vacío anterior durante el refresco de un cargo directo", async () => {
  leerCandidatos.mockResolvedValueOnce({ candidatos: [], truncado: false });
  render(<QueryClientProvider client={client}>
    <PanelConciliacionMovimiento movimiento={{ ...movimiento, cargo: 4, abono: 0 }}
      onClose={vi.fn()} vinculo={{ estado: "vinculado", directo: true }} />
  </QueryClientProvider>);
  fireEvent.click(screen.getByText("Revisar asociación a un pago"));
  expect(await screen.findByText(/Sin pagos compatibles/)).toBeVisible();
  expect(screen.queryByText(/busca pagos múltiples/)).toBeNull();
  expect(screen.getByText("Buscar pagos múltiples")).not.toBeVisible();
  fireEvent.click(screen.getByText("Otras acciones"));
  expect(screen.getByText("Buscar pagos múltiples")).toBeVisible();
  leerCandidatos.mockReturnValueOnce(new Promise(() => {}));
  void client.refetchQueries();
  await screen.findByText(/Actualizando pagos candidatos/);
  expect(screen.queryByText(/Sin pagos compatibles/)).toBeNull();
  expect(screen.getByText(/Evita registrar otro pago/)).toBeVisible();
  fireEvent.click(screen.getByText("Volver al cargo directo"));
  expect(screen.queryByText(/Actualizando pagos candidatos/)).toBeNull();
});

function montar(mov = movimiento) {
  return render(<QueryClientProvider client={client}>
    <PanelConciliacionMovimiento movimiento={mov} onClose={vi.fn()} />
  </QueryClientProvider>);
}

beforeEach(() => {
  leerCandidatos.mockReset();
  mutar.mockClear();
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
});
afterEach(() => {
  expect(mutar).not.toHaveBeenCalled();
  client.clear();
});

it("envía la transición de reactivación y comunica su resultado por separado", async () => {
  renderHook(() => useDesconciliar(true));
  const [config] = feedback.mock.lastCall!;
  expect(config.successTitle).toBe("Movimiento reactivado");
  await config.mutationFn("ignorado");
  expect(cambiarEstado).toHaveBeenCalledWith("ignorado", true);
});

it("bloquea reactivar un ignorado si conserva una relación de pago", () => {
  montar({ ...movimiento, estado_conciliacion: "Ignorado", pago_factura_id: "cobro" });
  expect(screen.getByText(/Ya incluido en el saldo del auxiliar/)).toBeVisible();
  expect(screen.getByText(/Este apunte tiene relaciones previas/)).toBeVisible();
  expect(screen.queryByRole("button", { name: /Reactivar/ })).toBeNull();
  expect(leerCandidatos).not.toHaveBeenCalled();
});

describe("candidatos de conciliación: lectura y recuperación", () => {
  it("durante la primera carga no afirma ausencia de pagos", () => {
    leerCandidatos.mockReturnValue(new Promise(() => {}));
    montar();
    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText(/No encontramos pagos compatibles/)).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("permite reintentar el error inicial y recupera candidatos sin registrar pagos", async () => {
    leerCandidatos.mockRejectedValueOnce(new Error("Lectura simulada fallida"));
    montar();
    expect(await screen.findByRole("alert")).toHaveTextContent(/No pudimos consultar los pagos/);
    expect(screen.queryByText(/No encontramos pagos compatibles/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Crea el pago manualmente/)).not.toBeInTheDocument();
    let resolver = (_res: SugerenciasResultado) => {};
    leerCandidatos.mockReturnValueOnce(new Promise<SugerenciasResultado>((resolve) => { resolver = resolve; }));
    fireEvent.click(screen.getByRole("button", { name: /Reintentar búsqueda/ }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true"));
    await act(async () => { resolver(resultado); });
    expect(await screen.findByText("Cliente de prueba")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(leerCandidatos).toHaveBeenCalledTimes(2);
    expect(leerCandidatos).toHaveBeenLastCalledWith(movimiento);
  });

  it("sólo un resultado vacío confirmado pide comprobar si el pago ya está registrado", async () => {
    leerCandidatos.mockResolvedValueOnce({ candidatos: [], truncado: false });
    montar();
    expect(await screen.findByText(/Revisa en Cobranza o Compras si el pago ya está registrado/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("conserva los candidatos anteriores al fallar una actualización y permite recuperarlos", async () => {
    leerCandidatos.mockResolvedValueOnce(resultado);
    montar();
    await screen.findByText("Cliente de prueba");
    leerCandidatos.mockRejectedValueOnce(new Error("Actualización simulada fallida"));
    await act(async () => { await client.refetchQueries(); });
    expect(await screen.findByRole("alert")).toHaveTextContent(/últimos datos cargados/);
    expect(screen.getByText("Cliente de prueba")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Revisar Cliente de prueba" })).toBeEnabled();
    expect(screen.queryByText(/No encontramos pagos compatibles/)).not.toBeInTheDocument();
    let resolver = (_res: SugerenciasResultado) => {};
    leerCandidatos.mockReturnValueOnce(new Promise<SugerenciasResultado>((resolve) => { resolver = resolve; }));
    fireEvent.click(screen.getByRole("button", { name: /Reintentar búsqueda/ }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Reintentar búsqueda/ })).toBeDisabled());
    expect(screen.getByText("Cliente de prueba")).toBeInTheDocument();
    await act(async () => { resolver(resultado); });
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(screen.getByText("Cliente de prueba")).toBeInTheDocument();
  });

  it("no presenta un vacío anterior como consulta actual confirmada si el refresco falla", async () => {
    leerCandidatos.mockResolvedValueOnce({ candidatos: [], truncado: false });
    montar();
    await screen.findByText(/No encontramos pagos compatibles/);
    leerCandidatos.mockRejectedValueOnce(new Error("Actualización simulada fallida"));
    await act(async () => { await client.refetchQueries(); });
    expect(await screen.findByRole("alert")).toHaveTextContent(/últimos datos cargados/);
    expect(screen.queryByText(/No encontramos pagos compatibles/)).not.toBeInTheDocument();
  });

  it("un movimiento diferente no hereda los candidatos anteriores al fallar su lectura", async () => {
    leerCandidatos.mockResolvedValueOnce(resultado);
    const vista = montar();
    await screen.findByText("Cliente de prueba");
    leerCandidatos.mockRejectedValueOnce(new Error("Lectura del segundo movimiento fallida"));
    vista.rerender(<QueryClientProvider client={client}>
      <PanelConciliacionMovimiento movimiento={{ ...movimiento, id: "otro-movimiento-ficticio" }} onClose={vi.fn()} />
    </QueryClientProvider>);
    expect(await screen.findByRole("alert")).toHaveTextContent(/No pudimos consultar los pagos/);
    expect(screen.queryByText("Cliente de prueba")).not.toBeInTheDocument();
  });
});
