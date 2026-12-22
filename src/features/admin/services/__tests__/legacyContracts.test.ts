import { describe, expect, it, vi } from "vitest";
import { migrarRolesLegacyDryRun, migrarRolesLegacyEjecutar } from "../migrarRolesLegacy";
import { runAuditoriaBackfillLegacy } from "../backfillLegacy";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

const fila = { id: "r", user_id: "u", rol_actual: "admin", rol_propuesto: "admin_org" };
const conteo = { admin_a_admin_org: 1, operador_a_coordinador_logistico: 0, viewer_a_customer_service: 0 };
const ejecutado_at = "2026-12-01T00:00:00Z";
const totales = { conceptos_actualizados: 1, embarques_afectados: 1, proformas_actualizadas: 0 };

describe("Respuestas administrativas de PostgreSQL", () => {
  it("acepta ambos orígenes de roles y sus conteos", async () => {
    const vista = {
      total_afectados: 2, organization_members: [{ ...fila, organization_id: "org", organizacion: null }],
      user_roles: [fila], mapa: { admin: "admin_org" },
    };
    const ejecucion = { ejecutado_at, total_migrados: 2, organization_members: conteo, user_roles: conteo };
    rpc.mockResolvedValueOnce({ data: vista }).mockResolvedValueOnce({ data: ejecucion });
    await expect(migrarRolesLegacyDryRun()).resolves.toEqual(vista);
    await expect(migrarRolesLegacyEjecutar()).resolves.toEqual(ejecucion);
  });

  it("expone únicamente el resumen consumido por la pantalla", async () => {
    rpc.mockResolvedValueOnce({ data: { ejecutado_at, totales, por_organizacion_proformas: [] } });
    await expect(runAuditoriaBackfillLegacy()).resolves.toEqual({ ejecutado_at, totales });
  });

  it.each([
    { leer: migrarRolesLegacyDryRun, datos: { total_afectados: 1, organization_members: [], mapa: {},
      user_roles: [{ ...fila, rol_propuesto: "desconocido" }] } },
    { leer: migrarRolesLegacyEjecutar, datos: { ejecutado_at, total_migrados: 1, user_roles: conteo } },
    { leer: runAuditoriaBackfillLegacy, datos: { ejecutado_at, totales: { ...totales, embarques_afectados: -1 } } },
  ])("rechaza un resultado inválido y propaga un error de permisos", async ({ leer, datos }) => {
    rpc.mockResolvedValueOnce({ data: datos });
    await expect(leer()).rejects.toThrow();
    const error = new Error("permiso denegado");
    rpc.mockResolvedValueOnce({ error });
    await expect(leer()).rejects.toBe(error);
  });
});
