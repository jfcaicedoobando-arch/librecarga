import { describe, it, expect, vi, beforeEach } from "vitest";

const { mock, mockNombresUsuarios, mockAvailableUsers } = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return {
    mock: createSupabaseMock(),
    mockNombresUsuarios: vi.fn(),
    mockAvailableUsers: vi.fn(),
  };
});

vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));
vi.mock("@/features/admin/services/usuario/availableUsers", () => ({
  fetchNombresUsuarios: mockNombresUsuarios,
  fetchAvailableUsers: mockAvailableUsers,
}));

import { 
  fetchVendedorasConfig, 
  crearVendedoraConfig,
  updateVendedoraConfig,
  fetchUsuariosVendedores,
  fetchEmbarquesSinVendedora,
  asignarVendedoraEmbarque
} from "../vendedoras";
import { buildNombreVendedoraMap } from "../devengadas.helpers";
import { UNRESOLVED_EMAIL } from "@/features/admin/services/usuario";

describe("vendedoras service", () => {
  beforeEach(() => {
    mock.tableCalls.length = 0;
    mock.resetResults();
    mockNombresUsuarios.mockReset();
    mockAvailableUsers.mockReset();
  });

  it("devengadas conserva los nombres solicitados sin repetir ni incluir otros usuarios", async () => {
    mockNombresUsuarios.mockResolvedValueOnce([
      { id: "u1", full_name: "Ana" }, { id: "u2", full_name: null },
      { id: "u3", full_name: "Eva" }, { id: "u4", full_name: "Bea" },
    ]);
    expect(await buildNombreVendedoraMap(["u4", "u1", "u2", "u1", "ausente"])).toEqual({
      u1: "Ana", u4: "Bea",
    });
    expect(mockNombresUsuarios).toHaveBeenCalledTimes(1);
  });

  it("devengadas evita consultas vacías y tolera un directorio indisponible", async () => {
    expect(await buildNombreVendedoraMap([])).toEqual({});
    expect(mockNombresUsuarios).not.toHaveBeenCalled();
    mockNombresUsuarios.mockRejectedValueOnce(new Error("sin directorio"));
    expect(await buildNombreVendedoraMap(["u1"])).toEqual({});
    expect(mockNombresUsuarios).toHaveBeenCalledTimes(1);
  });

  it("fetchVendedorasConfig: mezcla con nombres y maneja errores de usuarios", async () => {
    // 1. Success
    mock.setTableResult("vendedora_config", { data: [{ user_id: "u1", porcentaje_default: 5 }], error: null });
    mockNombresUsuarios.mockResolvedValueOnce([{ id: "u1", full_name: "Ana Uno" }]);
    const res = await fetchVendedorasConfig();
    expect(res[0].nombre).toBe("Ana Uno");
    expect(res[0].email).toBeNull();
    expect(res[0].estadoIdentidad).toBe("resuelta");

    // 2. buildNombreMap empty ids
    mock.setTableResult("vendedora_config", { data: [], error: null });
    expect(await fetchVendedorasConfig()).toEqual([]);

    // 3. fetchNombresUsuarios falla (buildNombreMap catch)
    mock.setTableResult("vendedora_config", { data: [{ user_id: "u1" }], error: null });
    mockNombresUsuarios.mockRejectedValueOnce(new Error("fail"));
    const resFail = await fetchVendedorasConfig();
    expect(resFail[0].nombre).toBe(UNRESOLVED_EMAIL);
    expect(resFail[0].estadoIdentidad).toBe("error_consulta");
  });

  it("RFN-05 recupera la configuración inactiva después de la primera página", async () => {
    const primera = Array.from({ length: 200 }, (_, i) => ({ id: "cfg" + i, user_id: "usr" + i }));
    const inactiva = { id: "cfg201", user_id: "usr201", porcentaje_default: 8, activa: false };
    mock.setTableResultOnce("vendedora_config", { data: primera, error: null });
    mock.setTableResultOnce("vendedora_config", { data: [inactiva], error: null });
    mockNombresUsuarios.mockResolvedValue([]);
    const configs = await fetchVendedorasConfig(false, "org-prueba");
    expect(configs).toHaveLength(201);
    expect(configs.at(-1)).toMatchObject(inactiva);
    expect(mock.tableCalls.map((c) => c.opArgs[c.ops.indexOf("range")])).toEqual([[0, 199], [200, 399]]);
  });

  it("admin usa correo autorizado si falta full_name, sin convertir nombre en email", async () => {
    mock.setTableResult("organization_members", { data: [{ user_id: "u1", role: "vendedor" }], error: null });
    mockAvailableUsers.mockResolvedValue([{ id: "u1", full_name: null, email: "vendedora@example.test" }]);
    const [v] = await fetchUsuariosVendedores(true, "org-prueba");
    expect(v).toMatchObject({ nombre: "vendedora@example.test", email: "vendedora@example.test", identidadResuelta: true, estadoIdentidad: "resuelta" });
    expect(mockNombresUsuarios).not.toHaveBeenCalled();
    expect(mock.tableCalls[0].opArgs).toContainEqual(["organization_id", "org-prueba"]);
  });

  it("list-nombres sin nombre distingue ausencia de fallo y no pide correos privados", async () => {
    mock.setTableResult("organization_members", { data: [{ user_id: "u1", role: "vendedor" }], error: null });
    mockNombresUsuarios.mockResolvedValue([{ id: "u1", full_name: null }]);
    const [v] = await fetchUsuariosVendedores();
    expect(v).toMatchObject({ nombre: "Nombre no capturado", email: null, identidadResuelta: false, estadoIdentidad: "sin_nombre" });
    expect(mockAvailableUsers).not.toHaveBeenCalled();
  });

  it("deshabilita etiquetas repetidas sin un correo distinguible", async () => {
    mock.setTableResult("organization_members", { data: [{ user_id: "u1", role: "vendedor" }, { user_id: "u2", role: "vendedor" }], error: null });
    mockNombresUsuarios.mockResolvedValue([{ id: "u1", full_name: "Ana" }, { id: "u2", full_name: "Ana" }]);
    expect((await fetchUsuariosVendedores()).every((v) => !v.identidadResuelta)).toBe(true);
  });

  it("conserva el primer registro de cada ID y desambigua solo entre las vendedoras solicitadas", async () => {
    mock.setTableResult("vendedora_config", { data: [
      { user_id: "u1" }, { user_id: "u2" }, { user_id: "u3" }, { user_id: "u3" },
    ], error: null });
    mockNombresUsuarios.mockResolvedValue([
      { id: "u1", full_name: " ANA " }, { id: "u1", full_name: "Otro" },
      { id: "u2", full_name: "Ana" }, { id: "u3", full_name: "Vera" },
      { id: "u4", full_name: "VERA" },
    ]);
    const rows = await fetchVendedorasConfig(false, "org-prueba");
    expect(rows.map(r => [r.nombre, r.identidadResuelta])).toEqual([
      ["ANA", false], ["Ana", false], ["Vera", true], ["Vera", true],
    ]);
    expect(mockNombresUsuarios).toHaveBeenCalledOnce();
    expect(mockAvailableUsers).not.toHaveBeenCalled();
  });

  it("crearVendedoraConfig: inserta sin modificar una configuración previa", async () => {
    mock.setTableResult("vendedora_config", { data: [], error: null });
    await crearVendedoraConfig({ organization_id: "o1", user_id: "u1", porcentaje_default: 5 });
    expect(mock.tableCalls[0].ops).toContain("insert");
    expect(mock.tableCalls[0].ops).not.toContain("upsert");
  });

  it("updateVendedoraConfig: hace update", async () => {
    mock.setTableResult("vendedora_config", { data: [], error: null });
    await updateVendedoraConfig("id-1", { activa: false });
    expect(mock.tableCalls[0].ops).toContain("update");
    expect(mock.tableCalls[0].ops).toContain("eq");
  });

  it("fetchUsuariosVendedores: filtra por rol y ordena por nombre", async () => {
    mock.setTableResult("organization_members", { 
      data: [
        { user_id: "u1", role: "vendedor" }, 
        { user_id: "u2", role: "admin" },
        { user_id: "u3", role: "usuario" }
      ], 
      error: null 
    });
    mockNombresUsuarios.mockResolvedValue([
      { id: "u1", full_name: "Beto" },
      { id: "u2", full_name: "Ana" }
    ]);
    const res = await fetchUsuariosVendedores();
    expect(res.length).toBe(2);
    expect(res[0].nombre).toBe("Ana"); // Ordenado por nombre
    expect(res[1].nombre).toBe("Beto");
  });

  it("fetchEmbarquesSinVendedora: consulta embarques filtrando nulos", async () => {
    mock.setTableResult("embarques", { 
      data: [{ id: "e1", expediente: "EXP-1", cliente_nombre: "C1", created_at: "2023-01-01" }], 
      error: null 
    });
    const res = await fetchEmbarquesSinVendedora();
    expect(res[0].id).toBe("e1");
    expect(mock.tableCalls[0].ops).toContain("is");
  });

  it("asignarVendedoraEmbarque: actualiza vendedora_id", async () => {
    mock.setTableResult("embarques", { data: [{ id: "e1" }], error: null });
    await asignarVendedoraEmbarque("e1", "v1");
    expect(mock.tableCalls[0].ops).toContain("update");
    expect(mock.getMutationPayload("embarques", "update")).toEqual({ vendedora_id: "v1" });
  });

  it("asignarVendedoraEmbarque: sin fila afectada no reporta éxito", async () => {
    mock.setTableResult("embarques", { data: [], error: null });
    await expect(asignarVendedoraEmbarque("e1", "v1")).rejects.toThrow("No se pudo asignar");
  });

  it.each([
    ["fetchVendedorasConfig", fetchVendedorasConfig, []],
    ["crearVendedoraConfig", crearVendedoraConfig, [{ organization_id: "o1" }]],
    ["updateVendedoraConfig", updateVendedoraConfig, ["id1", { activa: true }]],
    ["fetchUsuariosVendedores", fetchUsuariosVendedores, []],
    ["fetchEmbarquesSinVendedora", fetchEmbarquesSinVendedora, []],
    ["asignarVendedoraEmbarque", asignarVendedoraEmbarque, ["e1", "v1"]],
  ])("%s: propaga error de supabase", async (_, fn, args) => {
    mock.resetResults();
    mock.setTableResult("vendedora_config", { data: null, error: new Error("db error") });
    mock.setTableResult("organization_members", { data: null, error: new Error("db error") });
    mock.setTableResult("embarques", { data: null, error: new Error("db error") });
    await expect((fn as any)(...args)).rejects.toThrow("db error");
  });
});
