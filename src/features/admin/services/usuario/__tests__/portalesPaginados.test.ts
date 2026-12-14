import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchUsuariosPortalAgente, fetchUsuariosPortalCliente } from "../portales";
import { UNRESOLVED_EMAIL } from "../constants";

const mock = vi.hoisted(() => ({ from: vi.fn(), directorio: vi.fn(), aviso: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mock.from } }));
vi.mock("@/services/userManagement/invoke", () => ({ invokeUserManagement: mock.directorio }));
vi.mock("@/lib/observability/logger", () => ({ logger: { warn: mock.aviso } }));

function preparar(n: number, fallo = false) {
  const filas = Array.from({ length: n }, (_, i) => ({ id: String(i), user_id: "u" + i }));
  const pagina = vi.fn((inicio: number, fin: number) => ({
    data: filas.slice(inicio, fin + 1), error: inicio > 0 && fallo ? new Error("Página incompleta") : null,
  }));
  mock.from.mockReturnValue({
    select() { return this; }, order() { return this; }, eq() { return this; }, range: pagina,
  });
  mock.directorio.mockImplementation(async ({ user_ids }: { user_ids: string[] }) => ({
    data: user_ids.map(id => ({ id, email: id + "@example.invalid" })), error: null,
  }));
  return { filas, pagina };
}

beforeEach(() => vi.resetAllMocks());

describe.each([
  ["clientes", fetchUsuariosPortalCliente], ["agentes", fetchUsuariosPortalAgente],
] as const)("Usuarios de portal de %s", (_, consultar) => {
  it("conserva los 1001 vínculos y consulta hasta 200 usuarios distintos por solicitud", async () => {
    const { pagina } = preparar(1001);
    const usuarios = await consultar("org");
    expect(usuarios).toHaveLength(1001);
    expect(pagina.mock.calls).toEqual([[0, 999], [1000, 1999]]);
    expect(mock.directorio.mock.calls.map(([c]) => c.user_ids.length)).toEqual([200, 200, 200, 200, 200, 1]);
    expect(mock.directorio).toHaveBeenLastCalledWith({
      action: "list-portal-emails", organization_id: "org", user_ids: ["u1000"],
    });
    expect(usuarios[1000].email).toBe("u1000@example.invalid");
  });

  it("conserva los vínculos duplicados, sin volver a resolver el mismo correo", async () => {
    const { filas } = preparar(201);
    filas[200].user_id = "u0";
    const usuarios = await consultar("org");
    expect(mock.directorio).toHaveBeenCalledTimes(1);
    expect(usuarios[200].email).toBe("u0@example.invalid");
  });

  it("si falla la segunda página, no publica un directorio parcial", async () => {
    preparar(1001, true);
    await expect(consultar("org")).rejects.toThrow("Página incompleta");
    expect(mock.directorio).not.toHaveBeenCalled();
  });

  it("aísla errores intermedios sin mezclar correos de otros lotes ni registrar el contenido", async () => {
    preparar(601);
    mock.directorio.mockResolvedValueOnce({ data: [
      { id: "u0", email: "ejemplo@example.invalid" }, { id: "u200", email: "otro@example.invalid" },
    ] }).mockResolvedValueOnce({ error: new Error("secreto") })
      .mockRejectedValueOnce(new Error("secreto"));
    const usuarios = await consultar("org");
    expect(usuarios[0].email).toBe("ejemplo@example.invalid");
    expect(usuarios[200].email).toBe(UNRESOLVED_EMAIL);
    expect(usuarios[400].email).toBe(UNRESOLVED_EMAIL);
    expect(usuarios[600].email).toBe("u600@example.invalid");
    expect(mock.aviso).toHaveBeenCalledTimes(2);
    for (const aviso of mock.aviso.mock.calls) {
      expect(aviso).toEqual(["portales", expect.stringMatching(/^No se pudo .+ un lote de correos\.$/)]);
    }
  });

  it("limita la lectura a una empresa y evita llamadas si no hay vínculos", async () => {
    preparar(0);
    await expect(consultar()).rejects.toThrow("LC_ORG_REQUERIDA");
    expect(mock.from).not.toHaveBeenCalled();
    expect(await consultar("org")).toEqual([]);
    expect(mock.directorio).not.toHaveBeenCalled();
  });
});
