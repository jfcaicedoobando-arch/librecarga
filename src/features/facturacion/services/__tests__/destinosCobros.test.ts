import { beforeEach, describe, expect, it, vi } from "vitest";
import { destinosCobros } from "../destinosCobros";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { setAuthSnapshot } from "@/lib/auth/authSnapshot";

const m = vi.hoisted(() => {
  const query = {
    select: vi.fn(() => query), eq: vi.fn(() => query), in: vi.fn(() => query), is: vi.fn(),
  };
  return { query, from: vi.fn(() => query) };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: m.from } }));

function sesion(organizationId: string | null) {
  setAuthSnapshot({ userId: "contador", organizationId, organizationName: null,
    role: "contador", effectiveRole: "contador", email: null });
  return captureAuthDataScope();
}

beforeEach(() => {
  vi.clearAllMocks();
  m.query.is.mockResolvedValue({ data: [], error: null });
});

describe("F116-007 · identificación de facturas al recuperar", () => {
  it("consulta sólo folio y cliente de documentos del ámbito activo, sin exigir saldo pendiente", async () => {
    const fila = { id: "f1", numero: "FA-07", cliente_nombre: "Cliente de prueba" };
    m.query.is.mockResolvedValueOnce({ data: [fila], error: null });
    expect(await destinosCobros(["f1", "f2", "f1"], sesion("org-a"))).toEqual([fila]);
    expect(m.from).toHaveBeenCalledOnce();
    expect(m.from).toHaveBeenCalledWith("facturas");
    expect(m.query.select).toHaveBeenCalledWith("id, numero, cliente_nombre");
    expect(m.query.eq).toHaveBeenCalledWith("organization_id", "org-a");
    expect(m.query.in).toHaveBeenCalledWith("id", ["f1", "f2"]);
    expect(m.query.is).toHaveBeenCalledWith("deleted_at", null);
  });

  it("sin organización no consulta y rechaza una lectura que terminó tras el cambio de empresa", async () => {
    expect(await destinosCobros(["f1"], sesion(null))).toEqual([]);
    expect(m.from).not.toHaveBeenCalled();
    const original = sesion("org-a");
    m.query.is.mockImplementationOnce(async () => {
      sesion("org-b");
      return { data: [{ id: "f1", cliente_nombre: "Cliente anterior" }], error: null };
    });
    await expect(destinosCobros(["f1"], original)).rejects.toThrow(/organización/);
  });

  it("limita el tamaño de cada listado y entrega el error de consulta", async () => {
    const ids = Array.from({ length: 210 }, (_, i) => "f" + i);
    await destinosCobros(ids, sesion("org-a"));
    expect(m.from).toHaveBeenCalledTimes(2);
    m.query.is.mockResolvedValueOnce({ data: null, error: new Error("consulta no disponible") });
    await expect(destinosCobros(["f1"], sesion("org-a"))).rejects.toThrow(/no disponible/);
  });
});
