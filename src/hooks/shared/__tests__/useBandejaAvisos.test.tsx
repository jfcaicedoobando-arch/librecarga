import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { createWrapper } from "@/test/utils/queryWrapper";
import { useBandejaAvisos } from "../useBandejaAvisos";

it("con la campana cerrada sólo cuenta y al abrir permite consultar pendientes antiguos", async () => {
  const contar = vi.fn(async () => 5000);
  const leer = vi.fn(async (pagina: number) => [pagina]);
  const { result, rerender } = renderHook(({ open, org }) =>
    useBandejaAvisos({ enabled: true, open, key: ["avisos", org], contar, leer }),
    { wrapper: createWrapper(), initialProps: { open: false, org: "A" } });
  await waitFor(() => expect(result.current.noLeidas).toBe(5000));
  expect(leer).not.toHaveBeenCalled();
  rerender({ open: true, org: "A" });
  await waitFor(() => expect(result.current.data).toEqual([-1]));
  act(() => result.current.setPagina(99));
  await waitFor(() => expect(result.current.data).toEqual([99]));
  contar.mockResolvedValue(0);
  rerender({ open: false, org: "B" });
  expect(result.current.data).toBeUndefined();
  await waitFor(() => expect(contar).toHaveBeenCalledTimes(2));
  expect(leer).toHaveBeenCalledTimes(2);
});
