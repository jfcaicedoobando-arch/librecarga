import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { usePilotoBancario } from "../usePilotoBancario";

const { rpc, org } = vi.hoisted(() => ({
  rpc: vi.fn(),
  org: { organizationId: "a", orgListo: false },
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("../useOrgFilter", () => ({ useOrgFilter: () => org }));

it("aísla la activación, desconoce errores y descarta una respuesta de la empresa anterior", async () => {
  let finish!: (value: { data: boolean }) => void;
  rpc.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }))
    .mockResolvedValueOnce({ data: false })
    .mockResolvedValueOnce({ data: true })
    .mockResolvedValueOnce({ error: new Error("Sin permiso") });
  const h = renderHook(usePilotoBancario);
  expect(h.result.current).toBeNull();
  expect(rpc).not.toHaveBeenCalled();
  org.orgListo = true;
  h.rerender();
  org.organizationId = "b";
  h.rerender();
  await waitFor(() => expect(h.result.current).toBe(false));
  expect(rpc).toHaveBeenLastCalledWith("conciliacion_habilitada", { p_org: "b" });
  await act(async () => finish({ data: true }));
  expect(h.result.current).toBe(false);
  org.organizationId = "a";
  h.rerender();
  await waitFor(() => expect(h.result.current).toBe(true));
  org.organizationId = "c";
  await act(async () => h.rerender());
  expect(h.result.current).toBeNull();
});

it("reintenta la verificación en la misma empresa sin activar la modalidad histórica durante un fallo", async () => {
  org.organizationId = "reintento";
  org.orgListo = true;
  rpc.mockReset().mockResolvedValueOnce({ error: new Error("Interrupción") }).mockResolvedValueOnce({ data: true });
  const h = renderHook((turno: number) => usePilotoBancario(turno), { initialProps: 0 });
  await waitFor(() => expect(rpc).toHaveBeenCalledOnce());
  expect(h.result.current).toBeNull();
  h.rerender(1);
  await waitFor(() => expect(h.result.current).toBe(true));
  expect(rpc).toHaveBeenCalledTimes(2);
});
