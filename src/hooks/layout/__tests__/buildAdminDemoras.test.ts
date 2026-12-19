import { describe, expect, it } from "vitest";
import { buildAdmin } from "../sidebarRoleBuilders";
import { SIDEBAR_CRM_ITEMS, SIDEBAR_SISTEMA_ITEMS } from "@/components/layout/sidebarItems";
import {
  EDITAR_AUDITORIA_REVISIONES,
  EDITAR_DIRECTORIO_COMERCIAL,
} from "@/lib/access/permissionMatrix";

describe("buildAdmin y listas de permisos Lote 5", () => {
  it("incluye /embarques/demoras en la sección Operación de buildAdmin", () => {
    const sections = buildAdmin({
      crmItems: SIDEBAR_CRM_ITEMS,
      sistemaItems: SIDEBAR_SISTEMA_ITEMS,
    });
    const operacion = sections.find((s) => s.label === "Operación");
    expect(operacion?.items.map((it) => it.url)).toContain("/embarques/demoras");
  });

  it("define EDITAR_DIRECTORIO_COMERCIAL como espejo exacto de RLS", () => {
    expect([...EDITAR_DIRECTORIO_COMERCIAL]).toEqual([
      "super_admin",
      "admin_org",
      "admin",
      "operador",
      "coordinador_logistico",
      "ejecutivo_pricing",
      "gerente_operaciones",
      "contador",
      "auxiliar_contable",
    ]);
  });

  it("define EDITAR_AUDITORIA_REVISIONES como espejo exacto de RLS", () => {
    expect([...EDITAR_AUDITORIA_REVISIONES]).toEqual([
      "super_admin",
      "admin",
      "admin_org",
      "operador",
      "gerente_operaciones",
      "coordinador_logistico",
    ]);
  });
});
