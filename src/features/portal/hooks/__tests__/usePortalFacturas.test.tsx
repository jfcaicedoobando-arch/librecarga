import { type PropsWithChildren } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { usePortalFacturas } from "../usePortalData";

const { cargar } = vi.hoisted(() => ({ cargar: vi.fn() }));
vi.mock("@/features/portal/services", () => ({ fetchPortalFacturas: cargar }));

it("separa clientes y búsquedas, oculta la fila testigo y deduplica al avanzar", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const primera = Array.from({ length: 51 }, (_, i) => ({ id: String(i), fecha_emision: "2026-05-04" }));
  cargar.mockResolvedValueOnce(primera)
    .mockResolvedValueOnce(primera)
    .mockResolvedValueOnce([{ id: "49" }, { id: "50" }])
    .mockResolvedValueOnce([{ id: "otra" }])
    .mockResolvedValueOnce([]);
  const { result, rerender, unmount } = renderHook(
    ({ cliente, texto }) => usePortalFacturas([cliente], texto),
    { wrapper, initialProps: { cliente: "a", texto: "" } },
  );
  await waitFor(() => expect(result.current.data).toHaveLength(50));
  expect(result.current.hasNextPage).toBe(true);
  await act(async () => { await result.current.fetchNextPage(); });
  await waitFor(() => expect(result.current.data).toHaveLength(51));
  expect(result.current.hasNextPage).toBe(false);
  expect(cargar).toHaveBeenNthCalledWith(3, ["a"], primera[49], "", expect.any(AbortSignal));
  rerender({ cliente: "a", texto: "otra" });
  expect(result.current.data).toBeUndefined();
  await waitFor(() => expect(result.current.data).toEqual([{ id: "otra" }]));
  rerender({ cliente: "b", texto: "otra" });
  expect(result.current.data).toBeUndefined();
  expect(cargar).toHaveBeenLastCalledWith(["b"], null, "otra", expect.any(AbortSignal));
  unmount();
  client.clear();
});

it.each(["baja", "alta"])("revalida las facturas y recalcula el cursor ante una %s", async cambio => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const filas = Array.from({ length: 60 }, (_, i) => ({ id: String(i), fecha_emision: "2026-06-01" }));
  cargar.mockImplementation((_clientes, cursor) => {
    const desde = cursor ? filas.findIndex(f => f.id === cursor.id) + 1 : 0;
    return Promise.resolve(filas.slice(desde, desde + 51));
  });
  const { result, unmount } = renderHook(() => usePortalFacturas(["a"]), { wrapper });
  await waitFor(() => expect(result.current.data).toHaveLength(50));
  if (cambio === "baja") filas.shift();
  else filas.unshift({ id: "nuevo", fecha_emision: "2026-06-02" });
  await act(async () => { await result.current.fetchNextPage(); });
  await waitFor(() => expect(result.current.data).toEqual(filas));
  expect(result.current.hasNextPage).toBe(false);
  unmount();
  client.clear();
});
