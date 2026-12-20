import { describe, it, expect, vi, beforeEach } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

import {
  fetchConfiguracionByOrg,
  fetchConfiguracion,
  fetchConfiguracionGlobal,
  updateConfiguracionByCategoriaClave,
} from "../index";

describe("configuracion service", () => {
  beforeEach(() => {
    mock.tableCalls.length = 0;
    mock.rpcCalls.length = 0;
    vi.clearAllMocks();
  });

  it("fetchConfiguracionByOrg consume la RPC fn_admin_org_config", async () => {
    mock.setRpcResult("fn_admin_org_config", { data: [], error: null });
    const res = await fetchConfiguracionByOrg("org1");
    expect(res).toEqual([]);
    expect(mock.rpcCalls).toEqual([{ fn: "fn_admin_org_config", args: { p_org: "org1" } }]);
    expect(mock.tableCalls.find((c) => c.table === "configuracion")).toBeUndefined();
  });

  it("fetchConfiguracionByOrg exige orgId", async () => {
    await expect(fetchConfiguracionByOrg("")).rejects.toThrow(/organizationId/);
  });

  it("fetchConfiguracionByOrg propaga error de Supabase", async () => {
    mock.setRpcResult("fn_admin_org_config", {
      data: null,
      error: { message: "boom" },
    });
    await expect(fetchConfiguracionByOrg("org1")).rejects.toThrow();
  });

  it("fetchConfiguracion filtra por organization_id y devuelve [] cuando data es null", async () => {
    mock.setTableResult("configuracion", { data: null, error: null });
    const res = await fetchConfiguracion("org1");
    expect(res).toEqual([]);
    const call = mock.tableCalls.find((c) => c.table === "configuracion");
    expect(call?.opArgs).toContainEqual(["organization_id", "org1"]);
  });

  it("fetchConfiguracion falla cerrado sin organizationId (Ola 4 · N11)", async () => {
    await expect(fetchConfiguracion("")).rejects.toThrow(/organizationId/);
    expect(mock.tableCalls.find((c) => c.table === "configuracion")).toBeUndefined();
  });

  it("updateConfiguracionByCategoriaClave hace upsert por item (defecto 5)", async () => {
    mock.setTableResult("configuracion", { data: [{ id: "c1" }], error: null });
    await updateConfiguracionByCategoriaClave("org1", [
      { categoria: "empresa", clave: "nombre", valor: "X" },
      { categoria: "empresa", clave: "rfc", valor: "Y" },
    ]);
    const calls = mock.tableCalls.filter((c) => c.table === "configuracion");
    expect(calls.length).toBe(2);
    expect(calls[0].ops).toContain("upsert");
  });

  it("updateConfiguracionByCategoriaClave falla si no se escribió ninguna fila (defecto 5)", async () => {
    mock.setTableResult("configuracion", { data: [], error: null });
    await expect(
      updateConfiguracionByCategoriaClave("org1", [
        { categoria: "empresa", clave: "nombre", valor: "X" },
      ]),
    ).rejects.toThrow(/no se escribió ningún registro/);
  });

  it("updateConfiguracionByCategoriaClave exige organizationId (Ola 4 · N11)", async () => {
    await expect(
      updateConfiguracionByCategoriaClave("", [
        { categoria: "empresa", clave: "nombre", valor: "X" },
      ]),
    ).rejects.toThrow(/organizationId/);
    expect(mock.tableCalls.filter((c) => c.table === "configuracion")).toHaveLength(0);
  });

  it("updateConfiguracionByCategoriaClave escribe el organization_id en el upsert (Ola 4 · N11)", async () => {
    mock.setTableResult("configuracion", { data: [{ id: "c1" }], error: null });
    await updateConfiguracionByCategoriaClave("org-9", [
      { categoria: "empresa", clave: "nombre", valor: "Z" },
    ]);
    const call = mock.tableCalls.find((c) => c.table === "configuracion");
    expect(JSON.stringify(call?.opArgs)).toContain("org-9");
  });
});

it("RBAC-H2 guarda IVA 8% fronterizo vía set_iva_frontera_habilitada y propaga error", async () => {
  mock.resetResults();
  mock.rpcCalls.length = 0;
  mock.tableCalls.length = 0;
  const item = [{ categoria: "facturacion", clave: "iva_frontera_habilitado", valor: true }];
  mock.setRpcResult("set_iva_frontera_habilitada", { data: null, error: null });
  await expect(updateConfiguracionByCategoriaClave("org9", item)).resolves.toBeUndefined();
  expect(mock.rpcCalls).toEqual([
    { fn: "set_iva_frontera_habilitada", args: { p_org: "org9", p_habilitada: true } },
  ]);
  expect(mock.tableCalls).toHaveLength(0);

  mock.setRpcResult("set_iva_frontera_habilitada", { data: null, error: { message: "sin permiso" } });
  await expect(updateConfiguracionByCategoriaClave("org9", item)).rejects.toMatchObject({ message: "sin permiso" });

  await expect(
    updateConfiguracionByCategoriaClave("org9", [{ categoria: "facturacion", clave: "iva_frontera_habilitado", valor: "si" }]),
  ).rejects.toThrow(/booleano/);
});

it("RBAC-M2 fetchConfiguracionGlobal devuelve [] con data null y propaga error", async () => {
  mock.resetResults();
  mock.setTableResult("configuracion_global", { data: null, error: null });
  expect(await fetchConfiguracionGlobal()).toEqual([]);
  mock.setTableResult("configuracion_global", { data: null, error: { message: "global-fail" } });
  await expect(fetchConfiguracionGlobal()).rejects.toThrow();
});

it("FIN-H03 guarda la pareja en una sola RPC y propaga su fallo", async () => {
  mock.resetResults();
  const valores = [
    { categoria: "operaciones", clave: "reconciliacion_varianza_alerta_pct", valor: 20 },
    { categoria: "operaciones", clave: "reconciliacion_varianza_critica_pct", valor: 30 },
  ];
  mock.setRpcResult("guardar_umbrales_reconciliacion", { data: null, error: { message: "Fallo atómico" } });
  await expect(updateConfiguracionByCategoriaClave("org9", valores)).rejects.toMatchObject({ message: "Fallo atómico" });
  expect(mock.rpcCalls).toHaveLength(1);
  expect(mock.tableCalls).toHaveLength(0);
  await expect(updateConfiguracionByCategoriaClave("org9", valores.slice(0, 1))).rejects.toThrow("juntos");
});
