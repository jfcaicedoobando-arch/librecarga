import { expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useCrearEmbarqueBorradorConDecision } from "../useRevalidacionTarifa";
import { notifyError } from "@/lib/ui/appFeedback";
import { crearEmbarqueBorradorConDecision } from "../../services/revalidacion";

vi.mock("@/lib/ui/appFeedback", () => ({ notifyError: vi.fn(), notifySuccess: vi.fn() }));
vi.mock("../../services/revalidacion", () => ({ crearEmbarqueBorradorConDecision: vi.fn() }));

it("8V deja la captura de TC al diálogo y conserva el aviso de un error técnico", async () => {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const { result } = renderHook(useCrearEmbarqueBorradorConDecision, {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  const crear = () => result.current.mutateAsync({
    cotizacionId: "cot-1", decision: "sin_cambios", tarifaIdAplicada: null, delta: null,
  });
  const tc = Object.assign(new Error("LC_COT_TC_REQUERIDO"), { code: "P0001" });
  const fallo = new Error("Error de conexión");
  vi.mocked(crearEmbarqueBorradorConDecision).mockRejectedValueOnce(tc).mockRejectedValueOnce(fallo);
  await act(async () => { await expect(crear()).rejects.toBe(tc); });
  expect(notifyError).not.toHaveBeenCalled();
  await act(async () => { await expect(crear()).rejects.toBe(fallo); });
  expect(notifyError).toHaveBeenCalledExactlyOnceWith(undefined, expect.objectContaining({ error: fallo }));
  client.clear();
});
