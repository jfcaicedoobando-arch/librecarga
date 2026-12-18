import { beforeEach, expect, it, vi } from "vitest";
import { contarNoLeidas } from "../notificacionesInternas";
import { contarPendientesCliente } from "@/features/portal/services/notificaciones";
import { contarEmbarquesActivos } from "@/features/portal-agente/services/agenteQueries";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));

const consulta = {
  select: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  is: vi.fn().mockReturnThis(),
  in: vi.fn().mockReturnThis(),
  count: 5000 as number | null,
  error: null as Error | null,
};

beforeEach(() => {
  vi.clearAllMocks();
  from.mockReturnValue(consulta);
  consulta.count = 5000;
  consulta.error = null;
});

it("cuenta pendientes internos por usuario y organización sin descargar mensajes", async () => {
  expect(await contarNoLeidas("usuario", "empresa")).toBe(5000);
  expect(from).toHaveBeenCalledWith("notificaciones_internas");
  expect(consulta.select).toHaveBeenCalledWith("id", { head: true, count: "exact" });
  expect(consulta.eq.mock.calls).toEqual([["usuario_id", "usuario"], ["leida", false], ["organization_id", "empresa"]]);
});

it("distingue cero pendientes del cliente de un conteo desconocido", async () => {
  consulta.count = 0;
  expect(await contarPendientesCliente()).toBe(0);
  expect(from).toHaveBeenCalledWith("notificaciones_cliente");
  expect(consulta.select).toHaveBeenCalledWith("id", { head: true, count: "exact" });
  expect(consulta.is).toHaveBeenCalledWith("leida_at", null);
});

it("el indicador de embarques pide activos vigentes sin recuperar la lista", async () => {
  expect(await contarEmbarquesActivos()).toBe(5000);
  expect(from).toHaveBeenCalledWith("embarques");
  expect(consulta.select).toHaveBeenCalledWith("id", { head: true, count: "exact" });
  expect(consulta.is).toHaveBeenCalledWith("deleted_at", null);
  expect(consulta.in).toHaveBeenCalledWith("estado", expect.arrayContaining(["Confirmado"]));
});

it.each([
  ["internas", () => contarNoLeidas("usuario")],
  ["cliente", contarPendientesCliente],
  ["agente", contarEmbarquesActivos],
] as const)("conserva el diagnóstico si falla el conteo de %s", async (_, contar) => {
  consulta.count = null;
  await expect(contar()).rejects.toThrow(/conteo/i);
  consulta.error = new Error("consulta fallida");
  await expect(contar()).rejects.toBe(consulta.error);
});
