import type { PropsWithChildren } from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { usePortalClienteName, usePortalContactoNombre, usePortalOrgName } from "../usePortalData";

const sesion = vi.hoisted(() => ({ user: { id: "" } }));
vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: () => sesion }));
vi.mock("@/features/portal/services", () => ({
  fetchPortalClienteName: async (id: string) => "cliente-" + id,
  fetchPortalContactoNombre: async (id: string) => "contacto-" + id,
  fetchPortalOrgName: async (id: string) => "org-" + id,
}));

it("espera la sesión y separa el saludo por usuario al cambiar de cuenta", async () => {
  const client = new QueryClient();
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result, rerender, unmount } = renderHook(() => [
    usePortalClienteName().data, usePortalContactoNombre().data, usePortalOrgName().data,
  ], { wrapper });
  expect(client.isFetching()).toBe(0);
  for (const id of ["a", "b"]) {
    sesion.user.id = id;
    rerender();
    expect(result.current).toEqual([undefined, undefined, undefined]);
    await waitFor(() => expect(result.current).toEqual(["cliente-" + id, "contacto-" + id, "org-" + id]));
  }
  unmount();
  client.clear();
});
