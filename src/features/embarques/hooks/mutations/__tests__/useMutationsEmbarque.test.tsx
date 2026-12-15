/**
 * Tests de mutation hooks de embarques: orquestación service + invalidación.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import React from "react";

vi.mock("@/features/embarques/services", () => ({
  crearEmbarqueRpc: vi.fn().mockResolvedValue({ id: "emb-new" }),
  duplicarEmbarqueRpc: vi.fn().mockResolvedValue([{ id: "emb-dup", expediente: "EXP-9" }]),
  actualizarEmbarqueRpc: vi.fn().mockResolvedValue(undefined),
  actualizarEstadoEmbarque: vi.fn().mockResolvedValue(undefined),
  avanzarEstadoEmbarqueRpc: vi.fn().mockResolvedValue(undefined),
  insertarNotaEmbarque: vi.fn().mockResolvedValue(undefined),
  insertEventoEmbarque: vi.fn().mockResolvedValue(undefined),
  uploadDocumentoEmbarque: vi.fn().mockResolvedValue(undefined),
  deleteDocumentoEmbarque: vi.fn().mockResolvedValue(undefined),
  createDocumentoEmbarqueRow: vi.fn().mockResolvedValue({ id: "doc-1" }),
  eliminarEmbarqueRpc: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/features/embarques/services/contenedores", () => ({
  crearMuchos: vi.fn().mockResolvedValue([]),
  sincronizarContenedores: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/ui/appFeedback", () => ({ notifySuccess: vi.fn(), notifyError: vi.fn() }));

import { crearEmbarqueRpc, actualizarEmbarqueRpc, insertarNotaEmbarque } from "@/features/embarques/services";
import { crearMuchos } from "@/features/embarques/services/contenedores";
import { eliminarEmbarqueRpc } from "@/features/embarques/services";
import { useCreateEmbarque } from "../useCreateEmbarque";
import { useUpdateEmbarque } from "../useUpdateEmbarque";
import { useEliminarEmbarque } from "../useDeleteEmbarque";
import { useCreateNotaEmbarque } from "../useNotaEmbarque";
import { queryKeys } from "@/lib/query";
import { captureAuthOperationScope, syncActiveOrganizationScope } from "@/lib/auth/authOperationScope";
import { getAuthSnapshot, setAuthSnapshot } from "@/lib/auth/authSnapshot";
import { notifySuccess, notifyError } from "@/lib/ui/appFeedback";

// v13.137.41: registramos cada QueryClient creado para limpiarlo en
// afterEach (cancelQueries → clear) y evitar leaks de subscripciones bajo
// singleFork. Antes cada test creaba un QC nuevo y nunca lo destruía.
const activeClients = new Set<QueryClient>();

afterEach(async () => {
  for (const qc of activeClients) {
    await qc.cancelQueries();
    qc.clear();
    qc.unmount();
  }
  activeClients.clear();
});

function makeWrapper() {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0, staleTime: 0 },
      mutations: { retry: false },
    },
  });
  activeClients.add(qc);
  const spy = vi.spyOn(qc, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) =>
    React.createElement(QueryClientProvider, { client: qc, children });
  return { qc, wrapper, spy };
}

it("invalida las notas y la actividad del embarque, incluso sin observadores", async () => {
  const { qc, wrapper } = makeWrapper();
  qc.setQueryData(queryKeys.embarques.notas("emb-1"), []);
  qc.setQueryData(queryKeys.embarques.actividad("emb-1"), []);
  qc.setQueryData(queryKeys.embarques.actividad("emb-2"), []);
  const { result } = renderHook(() => useCreateNotaEmbarque(), { wrapper });
  await act(() => result.current.mutateAsync({
    embarqueId: "emb-1", contenido: "Cita confirmada", usuario: "op@example.com", authScope: captureAuthOperationScope(),
  }));
  expect(qc.getQueryState(queryKeys.embarques.notas("emb-1"))?.isInvalidated).toBe(true);
  expect(qc.getQueryState(queryKeys.embarques.actividad("emb-1"))?.isInvalidated).toBe(true);
  expect(qc.getQueryState(queryKeys.embarques.actividad("emb-2"))?.isInvalidated).toBe(false);
  expect(notifySuccess).toHaveBeenCalledWith(undefined, { title: "Nota agregada" });
});

it.each(["éxito", "error"])("descarta el aviso de %s cuando cambia la organización durante el envío", async (respuesta) => {
  const anterior = getAuthSnapshot();
  setAuthSnapshot({ ...anterior, userId: "admin-qa", effectiveRole: "super_admin" });
  syncActiveOrganizationScope({ userId: "admin-qa", organizationId: "org-a" });
  const authScope = captureAuthOperationScope();
  const { wrapper, spy } = makeWrapper();
  const { result } = renderHook(() => useCreateNotaEmbarque(), { wrapper });
  const guardar = vi.mocked(insertarNotaEmbarque);
  guardar.mockClear();
  vi.mocked(notifySuccess).mockClear();
  vi.mocked(notifyError).mockClear();
  let completar!: () => void;
  const error = new Error("Respuesta de la organización anterior");
  guardar.mockImplementationOnce(() => new Promise<string>((resolve, reject) => {
    completar = respuesta === "éxito" ? () => resolve("nota-1") : () => reject(error);
  }));

  try {
    let resultado!: Promise<string | Error>;
    act(() => {
      resultado = result.current.mutateAsync({
        embarqueId: "emb-1", contenido: "Nota sintética", usuario: "op@example.com", authScope,
      }).catch((err: Error) => err);
    });
    await waitFor(() => expect(guardar).toHaveBeenCalledExactlyOnceWith("emb-1", "Nota sintética", "op@example.com", authScope));
    syncActiveOrganizationScope({ userId: "admin-qa", organizationId: "org-b" });
    await act(async () => {
      completar();
      expect(await resultado).toBe(respuesta === "éxito" ? "nota-1" : error);
    });
    expect(notifySuccess).not.toHaveBeenCalled();
    expect(notifyError).not.toHaveBeenCalled();
    expect(spy).not.toHaveBeenCalled();
  } finally {
    syncActiveOrganizationScope({ userId: null, organizationId: null });
    setAuthSnapshot(anterior);
  }
});

describe("useCreateEmbarque", () => {
  it("crea el embarque y NO llama crearMuchos cuando no hay contenedores", async () => {
    const { wrapper, spy } = makeWrapper();
    const { result } = renderHook(() => useCreateEmbarque(), { wrapper });
    await result.current.mutateAsync({
      embarque: {} as never,
      conceptosVenta: [],
      conceptosCosto: [],
      documentos: [],
    });
    expect(crearEmbarqueRpc).toHaveBeenCalled();
    expect(crearMuchos).not.toHaveBeenCalled();
    expect(spy).toHaveBeenCalledWith({ queryKey: queryKeys.embarques.all });
  });

  it("envía los contenedores DENTRO de la RPC (alta atómica, M-11)", async () => {
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useCreateEmbarque(), { wrapper });
    const contenedores = [
      { numero_contenedor: "A1", tipo_contenedor: "40HC", peso_kg: 0, volumen_m3: 0, piezas: 0 },
    ];
    await result.current.mutateAsync({
      embarque: {} as never,
      conceptosVenta: [],
      conceptosCosto: [],
      documentos: [],
      contenedores: contenedores as never,
    });
    expect(crearEmbarqueRpc).toHaveBeenCalledWith(expect.objectContaining({ contenedores }));
    // Ya no hay segunda llamada: si fallara, el embarque quedaría sin contenedores.
    expect(crearMuchos).not.toHaveBeenCalled();
  });


  it("usa el requestId provisto en vez de generar uno nuevo", async () => {
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useCreateEmbarque(), { wrapper });
    await result.current.mutateAsync({
      embarque: {} as never,
      conceptosVenta: [],
      conceptosCosto: [],
      documentos: [],
      requestId: "req-fixed",
    });
    expect(crearEmbarqueRpc).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: "req-fixed" }),
    );
  });
});

describe("useUpdateEmbarque", () => {
  it("A1 reserva la llave tras perder el acuse y sólo permite recuperar la misma captura", async () => {
    const { wrapper, qc } = makeWrapper();
    qc.setDefaultOptions({ mutations: { retry: 2, retryDelay: 0 } });
    const rpc = vi.mocked(actualizarEmbarqueRpc);
    rpc.mockClear().mockRejectedValueOnce({ message: "TypeError: Failed to fetch (local)" });
    const { result } = renderHook(() => useUpdateEmbarque(), { wrapper });
    const input = { id: "emb-1", embarque: {}, conceptosVenta: [], conceptosCosto: [], expectedUpdatedAt: "v1" };
    await expect(result.current.mutateAsync(input)).rejects.toMatchObject({ message: expect.stringContaining("fetch") });
    await expect(result.current.mutateAsync({ ...input, contenedores: [] })).rejects.toThrow("sin confirmar");
    expect(rpc).toHaveBeenCalledOnce();
    await result.current.mutateAsync({ ...input });
    await result.current.mutateAsync(input);
    const ids = rpc.mock.calls.map(([args]) => args.requestId);
    expect(ids[0]).toBeTruthy();
    expect(ids[1]).toEqual(ids[0]);
    expect(ids[2]).not.toEqual(ids[0]);
  });
  it("envía los contenedores dentro de la RPC e invalida las queries", async () => {
    const { wrapper, spy } = makeWrapper();
    const { result } = renderHook(() => useUpdateEmbarque(), { wrapper });
    await result.current.mutateAsync({
      id: "emb-1",
      embarque: {},
      conceptosVenta: [],
      conceptosCosto: [],
      contenedores: [],
    });
    expect(actualizarEmbarqueRpc).toHaveBeenCalledWith(expect.objectContaining({ id: "emb-1", contenedores: [] }));
    expect(spy).toHaveBeenCalledWith({ queryKey: queryKeys.embarques.detail("emb-1") });
  });

  it("omite los contenedores si son undefined", async () => {
    const { wrapper } = makeWrapper();
    vi.mocked(actualizarEmbarqueRpc).mockClear();
    const { result } = renderHook(() => useUpdateEmbarque(), { wrapper });
    await result.current.mutateAsync({
      id: "emb-2",
      embarque: {},
      conceptosVenta: [],
      conceptosCosto: [],
    });
    expect(vi.mocked(actualizarEmbarqueRpc).mock.calls[0]?.[0]).not.toHaveProperty("contenedores");
  });
});

describe("useEliminarEmbarque", () => {
  it("invoca el service y invalida embarques y cotizaciones", async () => {
    const { wrapper, spy } = makeWrapper();
    const { result } = renderHook(() => useEliminarEmbarque(), { wrapper });
    await result.current.mutateAsync("emb-9");
    expect(eliminarEmbarqueRpc).toHaveBeenCalledWith("emb-9");
    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith({ queryKey: queryKeys.embarques.all });
      expect(spy).toHaveBeenCalledWith({ queryKey: queryKeys.cotizaciones.all });
    });
  });

  it("transmite el scope de confirmación fijo hasta la frontera del service", async () => {
    const scope = { organizationId: "org-original", isCurrent: () => true, assertCurrent: () => {} };
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useEliminarEmbarque(scope), { wrapper });
    await result.current.mutateAsync("emb-9");
    expect(eliminarEmbarqueRpc).toHaveBeenLastCalledWith("emb-9", scope);
  });

});
