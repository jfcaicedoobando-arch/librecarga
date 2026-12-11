import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getAuthSnapshot, setAuthSnapshot } from "@/lib/auth/authSnapshot";
import { syncActiveOrganizationScope } from "@/lib/auth/authOperationScope";
import { EVENTO_ORGANIZACION_CAMBIO } from "@/lib/auth/organizacionEsperada";
import { buscarGlobal } from "@/features/search/services/busquedaGlobal";
import { fetchDesactivadosOrg, setActivoOrg } from "../catalogoOrgVisibilidad";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
const inicial = getAuthSnapshot();
beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: [], error: null });
  setAuthSnapshot({ ...inicial, userId: "sa", role: "super_admin", effectiveRole: "super_admin" });
  syncActiveOrganizationScope({ userId: "sa", organizationId: "a" });
});
afterEach(() => {
  syncActiveOrganizationScope({ userId: null, organizationId: null });
  setAuthSnapshot(inicial);
});

it("TR116-001 vincula búsqueda, visibilidad y escritura con la organización presentada", async () => {
  await buscarGlobal("folio");
  await fetchDesactivadosOrg("puertos");
  await setActivoOrg("puertos", "p", false);
  expect(rpc.mock.calls).toEqual([
    ["busqueda_global_en_org", { p_org: "a", termino: "folio", limite: 5 }],
    ["catalogo_desactivados_en_org", { p_org: "a", p_catalogo: "puertos" }],
    ["catalogo_activar_en_org", { p_org: "a", p_catalogo: "puertos", p_item: "p", p_activo: false }],
  ]);
});
it("TR116-001 rechaza una respuesta desactualizada sin reintentar en otro contexto", async () => {
  const aviso = vi.fn();
  window.addEventListener(EVENTO_ORGANIZACION_CAMBIO, aviso, { once: true });
  rpc.mockResolvedValue({ data: null, error: { message: "LC_ORG_CAMBIO: elige empresa" } });
  await expect(setActivoOrg("puertos", "p", true)).rejects.toMatchObject({ name: "AuthOperationChangedError" });
  expect(aviso).toHaveBeenCalledOnce();
  expect(rpc).toHaveBeenCalledOnce();
});
it("TR116-001 sin selección no envía consultas ni cambios a la empresa del servidor", async () => {
  syncActiveOrganizationScope({ userId: "sa", organizationId: null });
  await expect(buscarGlobal("folio")).resolves.toEqual([]);
  await expect(setActivoOrg("puertos", "p", false)).rejects.toThrow();
  expect(rpc).not.toHaveBeenCalled();
});
