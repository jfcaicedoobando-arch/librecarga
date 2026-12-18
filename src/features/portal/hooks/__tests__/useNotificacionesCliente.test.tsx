import { expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { createWrapper } from "@/test/utils/queryWrapper";
import { useNotificacionesCliente } from "../useNotificacionesCliente";

const { contar, leer } = vi.hoisted(() => ({ contar: vi.fn(), leer: vi.fn() }));
vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u-1" } }) }));
vi.mock("@/hooks/shared/useOrgActiva", () => ({ useOrgActiva: () => ({ organizationId: "org-1" }) }));
vi.mock("@/features/portal/services", () => ({
  contarPendientesCliente: contar, fetchNotificacionesCliente: leer,
}));

it("mantiene el contador del portal al cerrar la campana y sólo lee avisos al abrir", async () => {
  contar.mockResolvedValue(51);
  leer.mockResolvedValue([{ id: "n1" }]);
  const { result, rerender } = renderHook((open: boolean) => useNotificacionesCliente(true, open),
    { wrapper: createWrapper(), initialProps: false });
  await waitFor(() => expect(result.current.noLeidas).toBe(51));
  expect(leer).not.toHaveBeenCalled();
  rerender(true);
  await waitFor(() => expect(result.current.data).toEqual([{ id: "n1" }]));
  expect(leer).toHaveBeenCalledWith(-1);
});
