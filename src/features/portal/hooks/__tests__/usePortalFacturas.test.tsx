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
  cargar.mockResolvedValueOnce(Array.from({ length: 51 }, (_, i) => ({ id: String(i) })))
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
  expect(cargar).toHaveBeenNthCalledWith(2, ["a"], 1, "", expect.any(AbortSignal));
  rerender({ cliente: "a", texto: "otra" });
  expect(result.current.data).toBeUndefined();
  await waitFor(() => expect(result.current.data).toEqual([{ id: "otra" }]));
  rerender({ cliente: "b", texto: "otra" });
  expect(result.current.data).toBeUndefined();
  expect(cargar).toHaveBeenLastCalledWith(["b"], 0, "otra", expect.any(AbortSignal));
  unmount();
  client.clear();
});
