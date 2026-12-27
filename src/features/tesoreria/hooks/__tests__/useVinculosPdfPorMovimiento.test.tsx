import type { PropsWithChildren } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { consultaTesoreria, tesoreria } from "../../queryKeys";
import type { MovimientoBBVA } from "../../domain/conciliacionTypes";
import { useVinculosPdfPorMovimiento } from "@/features/tesoreria";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  piloto: vi.fn(),
  role: "contador",
  assertCurrent: vi.fn(),
}));

vi.mock("@/lib/auth/authOperationScope", () => ({
  captureAuthDataScope: () => ({
    userId: "actor", organizationId: "org", generation: 1, role: mocks.role, assertCurrent: mocks.assertCurrent,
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
