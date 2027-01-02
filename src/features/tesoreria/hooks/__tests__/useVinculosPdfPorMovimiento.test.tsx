import type { PropsWithChildren } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { consultaTesoreria, tesoreria } from "../../queryKeys";
import type { MovimientoBBVA } from "../../domain/conciliacionTypes";
import { useVinculosPdfPorMovimiento } from "@/features/tesoreria";
import { useRevisionMes } from "../useRevisionMes";
import { useDetalleMcp } from "../useSolicitudesMcp";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  piloto: vi.fn(),
  role: "contador",
  assertCurrent: vi.fn(),
  aprobar: vi.fn(),
}));

vi.mock("../../services/mcp", () => ({
  leerPropuesta: async () => ({ id: "propuesta" }),
  decidirPropuesta: mocks.aprobar,
}));

vi.mock("@/lib/auth/authOperationScope", () => ({
  captureAuthDataScope: () => ({
    userId: "actor", organizationId: "org", generation: 1, role: mocks.role, assertCurrent: mocks.assertCurrent, isCurrent: () => true,
  }),
}));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ role: mocks.role }) }));
vi.mock("@/services/conciliacion2027", () => ({
  clienteConciliacion: () => ({ rpc: mocks.rpc }),
  consultarPiloto: mocks.piloto,
}));

const id = (n: number) => `aa401000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const fila = { movimiento: id(1), estado: "vinculado", cuenta: id(300), mes: "2026-08", linea: id(301) };

function setup(ids: readonly string[], periodo?: Parameters<typeof useVinculosPdfPorMovimiento>[1]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, ...renderHook(() => useVinculosPdfPorMovimiento(ids, periodo), { wrapper }) };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.piloto.mockResolvedValue(true);
  mocks.rpc.mockResolvedValue({ data: [], error: null });
  mocks.role = "contador";
});

describe("vínculos al PDF por movimiento", () => {
  it.each(["clasificar", "confirmar", "revertir"] as const)("refresca el auxiliar y el conteo al %s un reintegro", async tipo => {
    const { cuenta, mes } = fila;
    const client = new QueryClient();
    const wrapper = ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const claves = [tesoreria.movimientos(cuenta), tesoreria.movimientosPendientes("org"),
      tesoreria.estadoCuenta(cuenta, "2026-08-01", "2026-08-31"), tesoreria.vinculosPdfAll];
    for (const clave of claves) client.setQueryData(clave, []);
    mocks.rpc.mockImplementation(async (_, args) => args.p_accion === "revisar"
      ? { data: { moneda: "MXN", cierre: null, filas: [], movimientos: [] } }
      : { data: { ok: true } });
    const { result } = renderHook(() => useRevisionMes(cuenta, mes), { wrapper });
    await waitFor(() => expect(result.current.q.isSuccess).toBe(true));
    await act(async () => { await result.current.accion.mutateAsync({ tipo, datos: { linea: fila.linea } }); });
    for (const clave of claves) expect(client.getQueryState(clave)?.isInvalidated).toBe(true);
    expect(mocks.rpc.mock.calls.map(([, args]) => args.p_accion)).toEqual(["revisar", tipo, "revisar"]);
  });

  it("al aprobar una propuesta vuelve a leer el mes sin repetir la decisión ni perder su consulta", async () => {
    const { cuenta, mes } = fila;
    const onError = vi.fn();
    const client = new QueryClient({ queryCache: new QueryCache({ onError }), defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const sesion = { org: "org", persona: "actor", cuenta };
    const revisar = vi.fn().mockReturnValueOnce(["2026-08-31"]).mockReturnValue([]);
    mocks.rpc.mockImplementation(async (rpc: string) => rpc === "banco_operar"
      ? { data: { moneda: "USD", cierre: null, filas: [], movimientos: [], fechasLotePendiente: revisar() } }
      : { data: [fila] });
    mocks.aprobar.mockResolvedValue({ id: "propuesta", acuse: { estado: "registrada", solicitud: "propuesta" } });
    const mesActivo = renderHook(() => useRevisionMes(cuenta, mes), { wrapper });
    const propuesta = renderHook(() => useDetalleMcp(sesion, "propuesta"), { wrapper });
    await waitFor(() => expect(mesActivo.result.current.q.data?.fechasLotePendiente).toEqual(["2026-08-31"]));
    const lector = renderHook(() => useVinculosPdfPorMovimiento([fila.movimiento], { cuenta, mes, movimientos: [] }), { wrapper });
    await waitFor(() => expect(lector.result.current.isSuccess).toBe(true));
    expect(revisar).toHaveBeenCalledOnce();

    await act(async () => {
      await propuesta.result.current.decidir.mutateAsync({ accion: "aprobar", id: "propuesta", version: "v1", motivo: "Revisar lote" });
    });
    await waitFor(() => expect(mesActivo.result.current.q.data?.fechasLotePendiente).toEqual([]));
    expect(mocks.aprobar).toHaveBeenCalledOnce();
    expect(revisar).toHaveBeenCalledTimes(2);
    expect(onError).not.toHaveBeenCalled();
    mesActivo.unmount();
    await act(async () => { await client.invalidateQueries({ queryKey: tesoreria.evidencias(cuenta, mes) }); });
    expect(revisar).toHaveBeenCalledTimes(2);
  });

  it("exige el estado vigente, la misma línea, clasificación y aplicación íntegra", async () => {
    mocks.rpc.mockResolvedValue({ data: [fila], error: null });
    const { cuenta, mes } = fila;
    const mov = { id: id(1), cuenta_bancaria_id: cuenta, cargo: 4, abono: 0, estado_conciliacion: "Pendiente" } as MovimientoBBVA;
    const { result, client } = setup([mov.id], { cuenta, mes, movimientos: [mov] });
    const key = consultaTesoreria(tesoreria.evidencias(cuenta, mes), { userId: "actor", organizationId: "org", generation: 1 });
    const datos = { id: fila.linea, importe: -4, vinculos: [{ movimiento: mov.id, importe: 4 }],
      revision: { naturaleza: "Comisión bancaria", soporte: "CFDI", aclaracion: false } };
    await waitFor(() => expect(result.current.data?.has(mov.id)).toBe(true));
    expect(result.current.data?.get(mov.id)?.directo).toBeUndefined();
    act(() => { client.setQueryData(key, { filas: [datos] }); });
    await waitFor(() => expect(result.current.data?.get(mov.id)?.directo).toBe(true));
    act(() => { client.setQueryData(key, { filas: [{ ...datos, id: id(5) }] }); });
    await waitFor(() => expect(result.current.data?.get(mov.id)?.directo).toBeUndefined());
    expect(mocks.rpc).toHaveBeenCalledOnce();
  });
  it("agrupa los IDs únicos y conserva el destino sólo cuando existe", async () => {
    const ids = Array.from({ length: 205 }, (_, n) => id(n + 1));
    mocks.rpc
      .mockResolvedValueOnce({ data: [fila], error: null })
      .mockResolvedValueOnce({ data: [{ ...fila, movimiento: id(205), estado: "parcial", mes: null, linea: null }], error: null });
    const { result } = setup([...ids, id(1)]);
    await waitFor(() => expect(result.current.data?.size).toBe(2));
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
    expect(mocks.rpc.mock.calls[0]).toEqual(["banco_vinculos_pdf_movimiento", { p_movimientos: ids.slice(0, 200) }]);
    expect(mocks.rpc.mock.calls[1]).toEqual(["banco_vinculos_pdf_movimiento", { p_movimientos: ids.slice(200) }]);
    expect(result.current.data?.get(id(1))).toEqual({
      estado: "vinculado", href: `/tesoreria/conciliacion?cuenta=${id(300)}&mes=2026-08&linea=${id(301)}`,
    });
    expect(result.current.data?.get(id(205))).toEqual({ estado: "parcial", href: undefined });
  });

  it("retira el vínculo cuando la revisión posterior a un reverso llega vacía", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [fila], error: null });
    const { result, client } = setup([id(1)]);
    await waitFor(() => expect(result.current.data?.has(id(1))).toBe(true));
    await act(async () => { await client.invalidateQueries({ queryKey: tesoreria.vinculosPdfAll }); });
    await waitFor(() => expect(result.current.data?.size).toBe(0));
  });

  it("queda neutral ante un error al revalidar una prueba anterior", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [fila], error: null });
    const { result, client } = setup([id(1)]);
    await waitFor(() => expect(result.current.data?.has(id(1))).toBe(true));
    mocks.rpc.mockResolvedValueOnce({ data: null, error: new Error("Sin acceso") });
    await act(async () => { await client.invalidateQueries({ queryKey: tesoreria.vinculosPdfAll }); });
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
      expect(result.current.data).toBeUndefined();
    });
  });

  it("marca únicamente el préstamo documentado, vigente y cubierto en su totalidad", async () => {
    mocks.rpc.mockResolvedValue({ data: [fila], error: null });
    const { cuenta, mes } = fila;
    const mov = { id: id(1), cuenta_bancaria_id: cuenta, cargo: 0, abono: 75, estado_conciliacion: "Pendiente" } as MovimientoBBVA;
    const { result, client } = setup([mov.id], { cuenta, mes, movimientos: [mov] });
    const key = consultaTesoreria(tesoreria.evidencias(cuenta, mes), { userId: "actor", organizationId: "org", generation: 1 });
    const revision = { naturaleza: "Préstamo", soporte: "Otro", detalle: "Test", aclaracion: false };
    const datos = { id: fila.linea, importe: 75, vinculos: [{ movimiento: mov.id, importe: 75 }], revision };
    await waitFor(() => expect(result.current.data?.has(mov.id)).toBe(true));
    for (const cambio of [{ revision: null }, { revision: { ...revision, soporte: "Por revisar" } },
      { revision: { ...revision, aclaracion: true } }, { importe: 80 }, { id: id(5) }]) {
      act(() => { client.setQueryData(key, { filas: [datos] }); });
      await waitFor(() => expect(result.current.data?.get(mov.id)?.prestamo).toBe("Préstamo recibido"));
      act(() => { client.setQueryData(key, { filas: [{ ...datos, ...cambio }] }); });
      await waitFor(() => expect(result.current.data?.get(mov.id)?.prestamo).toBeUndefined());
    }
  });

  it("no consulta aplicaciones cuando falta el rol o el piloto", async () => {
    mocks.role = "viewer";
    const sinRol = setup([id(1)]);
    expect(sinRol.result.current.data).toBeUndefined();
    expect(mocks.piloto).not.toHaveBeenCalled();
    sinRol.unmount();
    mocks.role = "contador";
    mocks.piloto.mockResolvedValue(false);
    const sinPiloto = setup([id(1)]);
    await waitFor(() => expect(sinPiloto.result.current.isSuccess).toBe(true));
    expect(sinPiloto.result.current.data).toBeUndefined();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
