/**
 * Guardrail Fase P.3 (v13.301.89) — Materialización de retenciones de garantía.
 *
 * Blinda que la migración P.3 incluya:
 *  - RPC `materializar_factura_retencion_garantia` SECURITY DEFINER con
 *    `search_path=public`, cascada de roles, y los 5 códigos de error clave.
 *  - Trigger AFTER UPDATE `trg_garantia_auto_materializar` con manejo de
 *    excepciones que nunca bloquea el UPDATE del estado.
 *  - `REVOKE PUBLIC/anon` + `GRANT EXECUTE` restringido a authenticated y
 *    service_role.
 */
import { describe, it, expect } from "vitest";
import {
  extractBaselineAclLines,
  extractBaselineFunction,
  extractBaselineTrigger,
} from "@/test/helpers/baselineSql";

describe("Fase P.3 — Retención de garantía → factura CxP (v13.301.89)", () => {
  const { header, body: sql } = extractBaselineFunction("materializar_factura_retencion_garantia");
  const acl = extractBaselineAclLines("materializar_factura_retencion_garantia").join("\n");

  it("expone la RPC como SECURITY DEFINER con search_path fijo a public", () => {
    expect(header).toContain("SECURITY DEFINER");
    expect(header).toContain("SET search_path TO 'public'");
  });

  it("valida cascada de roles admin/admin_org/operador/super_admin", () => {
    const lower = sql.toLowerCase();
    expect(lower).toContain("'admin'");
    expect(lower).toContain("'admin_org'");
    expect(lower).toContain("'operador'");
    expect(lower).toContain("'super_admin'");
    expect(lower).toContain("lc_garantia_sin_rol");
  });

  it("levanta LC_GARANTIA_NO_RETENIDA cuando el estado no es 'retenido'", () => {
    expect(sql.toLowerCase()).toContain("lc_garantia_no_retenida");
  });

  it("bloquea materializar dos veces con LC_GARANTIA_FACTURA_YA_MATERIALIZADA", () => {
    expect(sql.toLowerCase()).toContain("lc_garantia_factura_ya_materializada");
  });

  it("exige naviera y proveedor mapeado por nombre en la organización", () => {
    expect(sql.toLowerCase()).toContain("lc_garantia_sin_naviera");
    expect(sql.toLowerCase()).toContain("lc_garantia_sin_proveedor_naviera");
    expect(sql).toMatch(/lower\(nombre\)\s*=\s*lower\(v_naviera_nombre\)/);
  });

  it("resuelve categoría de presupuesto (COGS con fallback) o falla explícito", () => {
    expect(sql.toLowerCase()).toContain("lc_garantia_sin_categoria_presupuesto");
    expect(sql).toMatch(/presupuesto_categorias/);
  });

  it("inserta proveedor_facturas en Borrador con folio interno y vincula a la garantía", () => {
    expect(sql).toMatch(/INSERT INTO public\.proveedor_facturas/);
    expect(sql).toMatch(/siguiente_folio_proveedor/);
    expect(sql).toMatch(/UPDATE public\.embarque_garantias_contenedor[\s\S]*?proveedor_factura_id/);
  });

  it("crea trigger AFTER UPDATE OF estado que auto-materializa hacia 'retenido'", () => {
    const trg = extractBaselineTrigger("trg_garantia_auto_materializar");
    expect(trg).toMatch(/AFTER UPDATE OF estado ON public\.embarque_garantias_contenedor/);
    const trgFn = extractBaselineFunction("garantia_auto_materializar").body;
    expect(trgFn).toMatch(/EXCEPTION WHEN OTHERS/);
    expect(trgFn.toLowerCase()).toContain("pendiente");
  });

  it("mantiene REVOKE PUBLIC/anon y GRANT sólo a authenticated y service_role", () => {
    expect(acl).toMatch(
      /REVOKE ALL ON FUNCTION public\.materializar_factura_retencion_garantia\([^)]*\) FROM PUBLIC;/,
    );
    expect(acl).toMatch(
      /GRANT ALL ON FUNCTION public\.materializar_factura_retencion_garantia\([^)]*\) TO authenticated;/,
    );
    expect(acl).toMatch(
      /GRANT ALL ON FUNCTION public\.materializar_factura_retencion_garantia\([^)]*\) TO service_role;/,
    );
    expect(acl).not.toMatch(/TO anon;/);
  });
});
