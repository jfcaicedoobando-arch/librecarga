import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { embarqueQueries } from "../queries";

const transporte = vi.hoisted(() => vi.fn<typeof fetch>());
vi.mock("@/integrations/supabase/client", async () => {
  const { createClient } = await import("@supabase/supabase-js");
  return {
    supabase: createClient("http://127.0.0.1:54321", "ci-mock", {
      global: { fetch: transporte },
      auth: { persistSession: false, autoRefreshToken: false },
    }),
  };
});

const filtros = {
  organizationId: "org", search: "", filterModo: "todos", filterCliente: "todos",
  filterOperador: "todos", page: 0, pageSize: 20,
};

describe("cancelación de lecturas sin observadores", () => {
  it.each(["detalle", "listado", "agrupado"])("interrumpe el transporte de %s", async (tipo) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const abortado = vi.fn();
    transporte.mockReset().mockImplementation((_url, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        abortado();
        reject(new DOMException("Lectura cancelada", "AbortError"));
      });
    }));
    const observer = tipo === "detalle"
      ? new QueryObserver(client, embarqueQueries.detail("e1"))
      : new QueryObserver(client, embarqueQueries.list(tipo === "agrupado"
        ? { ...filtros, agruparExpedientes: true } : filtros));
    const salir = observer.subscribe(() => {});
    const otro = observer.subscribe(() => {});
    await vi.waitFor(() => expect(transporte).toHaveBeenCalledTimes(1));
    salir();
    expect(abortado).not.toHaveBeenCalled();
    otro();
    expect(abortado).toHaveBeenCalledTimes(1);
    expect(client.isFetching()).toBe(0);
    client.clear();
  });
});
