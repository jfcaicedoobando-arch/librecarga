import { describe, it, expect, beforeEach, vi } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  const base = createSupabaseMock();
  const invoke = vi.fn();
  const getSession = vi.fn();
  return {
    ...base,
    invoke,
    getSession,
    supabase: {
      ...base.supabase,
      auth: { getSession },
      functions: { invoke },
    },
  };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

// Sólo se simula el logger local. Las pruebas comprueban el rechazo y el correo de respaldo.
const { loggerMock } = vi.hoisted(() => ({
  loggerMock: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/observability/logger", () => ({ logger: loggerMock }));

import {
  fetchUsuariosOrganizacion,
  directorioUsuariosFallo,
  updateUserRole,
  deleteUserViaEdgeFunction,
  createUserViaEdgeFunction,
  deleteUserViaEdgeFunctionAuth,
  UNRESOLVED_EMAIL,
} from "@/features/admin/services/usuario";

beforeEach(() => {
  mock.tableCalls.length = 0;
  mock.rpcCalls.length = 0;
  mock.resetResults();
  mock.invoke.mockReset();
  mock.getSession.mockReset();
  mock.getSession.mockResolvedValue({ data: { session: { access_token: "tok" } } });
});

describe("services/usuario", () => {
  it("fetchUsuariosOrganizacion combina members + emails", async () => {
    mock.setTableResult("organization_members", {
      data: [{ user_id: "u1", role: "admin", created_at: "2026-01-01" }],
      error: null,
    });
    mock.invoke.mockResolvedValue({
      data: [{ id: "u1", email: "a@b.com", created_at: "2026-02-01" }],
      error: null,
    });
    const r = await fetchUsuariosOrganizacion("org-1");
    expect(r[0].email).toBe("a@b.com");
    expect(r[0].role).toBe("admin");
  });

  it("fetchUsuariosOrganizacion expone full_name del directorio auth (VB-15)", async () => {
    mock.setTableResult("organization_members", {
      data: [{ user_id: "u1", role: "admin", created_at: "2026-01-01" }],
      error: null,
    });
    mock.invoke.mockResolvedValue({
      data: [{ id: "u1", email: "", created_at: "2026-02-01", full_name: "Admin Demo" }],
      error: null,
    });
    const r = await fetchUsuariosOrganizacion("org-1");
    expect(r[0].email).toBe(UNRESOLVED_EMAIL);
    expect(r[0].full_name).toBe("Admin Demo");
  });

  it("fetchUsuariosOrganizacion usa UNRESOLVED_EMAIL si edge falla y marca sólo ese resultado", async () => {
    mock.setTableResult("organization_members", {
      data: [{ user_id: "u1", role: "admin", created_at: "2026-01-01" }],
      error: null,
    });
    mock.invoke.mockResolvedValueOnce({ data: null, error: { message: "fail" } });
    const failedRows = await fetchUsuariosOrganizacion("org-1");
    expect(failedRows[0].email).toBe(UNRESOLVED_EMAIL);
    expect(directorioUsuariosFallo(failedRows)).toBe(true);

    mock.invoke.mockResolvedValueOnce({
      data: [{ id: "u1", email: "ok@b.com", created_at: "2026-02-01" }],
      error: null,
    });
    const okRows = await fetchUsuariosOrganizacion("org-1");
    expect(directorioUsuariosFallo(okRows)).toBe(false);
    expect(directorioUsuariosFallo(failedRows)).toBe(true);
  });

  it("fetchUsuariosOrganizacion propaga error de members", async () => {
    mock.setTableResult("organization_members", { data: null, error: { message: "boom" } });
    await expect(fetchUsuariosOrganizacion("org-1")).rejects.toThrow();
  });

  it("updateUserRole hace update", async () => {
    mock.setTableResult("organization_members", { data: { id: "m1" }, error: null });
    await expect(updateUserRole("u1", "admin", "org-1")).resolves.toBeUndefined();
  });

  it("updateUserRole falla si no actualiza filas", async () => {
    mock.setTableResult("organization_members", { data: null, error: null });
    await expect(updateUserRole("u1", "admin", "org-1")).rejects.toThrow(/No se actualizó el rol/);
  });

  it("updateUserRole propaga error", async () => {
    mock.setTableResult("organization_members", { data: null, error: { message: "fail" } });
    await expect(updateUserRole("u1", "admin", "org-1")).rejects.toThrow();
  });

  it("updateUserRole rechaza llamadas sin organizationId", async () => {
    await expect(updateUserRole("u1", "admin", "")).rejects.toThrow("LC_ORG_REQUERIDA");
    expect(mock.tableCalls).toHaveLength(0);
  });

  it("deleteUserViaEdgeFunction lanza si edge devuelve error", async () => {
    mock.invoke.mockResolvedValue({ data: null, error: { message: "no" } });
    await expect(deleteUserViaEdgeFunction("u1")).rejects.toThrow();
  });

  it("deleteUserViaEdgeFunction devuelve data ok", async () => {
    mock.invoke.mockResolvedValue({ data: { ok: true }, error: null });
    const r = await deleteUserViaEdgeFunction("u1");
    expect(r).toEqual({ ok: true });
  });

  it("createUserViaEdgeFunction rechaza el alta sin orgId (Ola 4 · N13)", async () => {
    await expect(
      createUserViaEdgeFunction({ email: "a@b.com", password: "xx", role: "admin" }),
    ).rejects.toThrow(/organización/i);
    expect(mock.invoke).not.toHaveBeenCalled();
  });

  it("createUserViaEdgeFunction manda organization_id a la edge function (Q-05)", async () => {
    mock.invoke.mockResolvedValueOnce({ data: [{ id: "u1", email: "previo@example.invalid" }], error: null });
    mock.invoke.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    mock.setTableResult("organization_members", {
      data: [{ user_id: "u1", role: "tesorero", created_at: "2026-01-01", organization_id: "org1", organizations: null }],
      error: null,
    });
    await createUserViaEdgeFunction({
      email: "Nuevo@B.com",
      password: "xx",
      role: "tesorero",
      orgId: "org1",
    });
    const body = mock.invoke.mock.calls.find((c) => c[1]?.body?.action === "create")?.[1].body;
    expect(body.organization_id).toBe("org1");
    expect(body.role).toBe("tesorero");
    expect(body.email).toBe("nuevo@b.com");
  });

  it("createUserViaEdgeFunction falla si la membresía no quedó creada (Q-05)", async () => {
    mock.invoke.mockResolvedValueOnce({ data: [], error: null })
      .mockResolvedValueOnce({ data: { user: { id: "u1" } }, error: null });
    mock.setTableResult("organization_members", { data: null, error: null });
    await expect(
      createUserViaEdgeFunction({ email: "a@b.com", password: "xx", role: "viewer", orgId: "o1" }),
    ).rejects.toThrow(/no quedó asignado/);
  });

  it("createUserViaEdgeFunction lanza si body trae error", async () => {
    mock.invoke.mockResolvedValue({ data: { error: "bad" }, error: null });
    await expect(
      createUserViaEdgeFunction({ email: "a", password: "x", role: "admin", orgId: "org1" }),
    ).rejects.toThrow();
  });

  it("TR116-002 · una respuesta parcial no permite invitar antes de verificar los correos", async () => {
    mock.setTableResult("organization_members", { data: [{ user_id: "u1" }, { user_id: "u2" }], error: null });
    const params = { email: "yaexiste@example.invalid", role: "viewer", orgId: "org1" };
    const usuarios = [{ id: "u1", email: "primero@example.invalid" }];
    mock.invoke.mockResolvedValueOnce({ data: usuarios, error: null });
    await expect(createUserViaEdgeFunction(params)).rejects.toThrow(/directorio/i);
    mock.invoke.mockResolvedValueOnce({ data: [...usuarios, { id: "u2", email: params.email }], error: null });
    await expect(createUserViaEdgeFunction(params)).rejects.toThrow(/ya existe/i);
    expect(mock.invoke.mock.calls.map((c) => c[1].body.action)).toEqual(["list", "list"]);
  });

  it("createUserViaEdgeFunction aborta si el directorio de auth no cargó (Ola 4 · N13)", async () => {
    mock.setTableResult("organization_members", {
      data: [{ user_id: "u9", role: "viewer", created_at: null, organization_id: "org1", organizations: null }],
      error: null,
    });
    mock.invoke.mockResolvedValue({ data: null, error: new Error("edge down") });
    await expect(
      createUserViaEdgeFunction({ email: "nuevo@b.com", password: "xx", role: "viewer", orgId: "org1" }),
    ).rejects.toThrow(/directorio/i);
  });

  it("deleteUserViaEdgeFunctionAuth lanza con error body", async () => {
    mock.invoke.mockResolvedValue({ data: { error: "bad" }, error: null });
    await expect(deleteUserViaEdgeFunctionAuth("u1")).rejects.toThrow();
  });

  it("deleteUserViaEdgeFunctionAuth ok", async () => {
    mock.invoke.mockResolvedValue({ data: { ok: true }, error: null });
    const r = await deleteUserViaEdgeFunctionAuth("u1");
    expect(r).toEqual({ ok: true });
  });
});
