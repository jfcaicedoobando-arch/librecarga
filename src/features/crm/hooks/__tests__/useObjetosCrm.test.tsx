import { expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useQueryClient } from "@tanstack/react-query";
import { createWrapper } from "@/test/utils/queryWrapper";
import { crm } from "../../queryKeys";
import { useCrearEmpresaCrm } from "../useObjetosCrm";

vi.mock("@/features/crm/services/objetosCrm", () => ({ crearEmpresa: vi.fn().mockResolvedValue("empresa-1") }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifySuccess: vi.fn(), notifyError: vi.fn() }));

it("al crear una empresa invalida el listado y los indicadores de leads de cada vendedor", async () => {
  const { result } = renderHook(() => ({ alta: useCrearEmpresaCrm(), client: useQueryClient() }), {
    wrapper: createWrapper(),
  });
  const { client, alta } = result.current;
  const claves = [crm.objetos.list("empresas", "", 1), crm.dashboard("kam-1"), crm.dashboard("kam-2")];
  for (const clave of claves) client.setQueryData(clave, []);
  await act(async () => { await alta.mutateAsync("Empresa de prueba"); });
  for (const clave of claves) expect(client.getQueryState(clave)?.isInvalidated).toBe(true);
});
