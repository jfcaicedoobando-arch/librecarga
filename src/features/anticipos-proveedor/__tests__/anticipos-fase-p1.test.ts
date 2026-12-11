/**
 * Guardrail Fase P.1 (v13.301.87) — Modelo de anticipos a proveedor.
 *
 * Blinda que la migración que introduce el sistema de anticipos incluya:
 *  - Tablas `anticipos_proveedor` y `anticipos_aplicaciones` con GRANTs, RLS
 *    y policies scoped por organización.
 *  - Columna `pagos_proveedor.es_anticipo_aplicado` con default false.
 *  - Trigger `trg_anticipo_saldo` sobre `anticipos_aplicaciones` que mantiene
 *    saldo_disponible/estado sincronizados.
 *  - RPCs SECURITY DEFINER (`registrar_anticipo_proveedor`,
 *    `aplicar_anticipo_a_factura`, `cancelar_anticipo_proveedor`) con
 *    validaciones de rol, saldo y consistencia.
 *  - REVOKE de PUBLIC/anon + GRANT restringido a authenticated/service_role.
 */
import { describe, it, expect } from "vitest";
import {
  extractBaselineAclLines,
  extractBaselineFunction,
  extractBaselinePolicies,
  extractBaselineTable,
  extractBaselineTrigger,
  readBaselineSql,
} from "@/test/helpers/baselineSql";

describe("Fase P.1 — Anticipos a proveedor", () => {
  const baseline = readBaselineSql();

  it("crea la tabla anticipos_proveedor con estados válidos y grants correctos", () => {
    const tbl = extractBaselineTable("anticipos_proveedor");
    expect(tbl).toMatch(
      /CHECK \(\(estado = ANY \(ARRAY\['disponible'::text, 'aplicado_parcial'::text, 'aplicado_total'::text, 'cancelado'::text(?:, 'devuelto'::text)?\]\)\)\)/,
    );
    const acl = extractBaselineAclLines("anticipos_proveedor").join("\n");
    expect(acl).toMatch(/GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public\.anticipos_proveedor TO authenticated;/);
    expect(acl).toMatch(/GRANT ALL ON TABLE public\.anticipos_proveedor TO service_role;/);
    expect(baseline).toMatch(/ALTER TABLE public\.anticipos_proveedor ENABLE ROW LEVEL SECURITY;/);
  });

  it("crea la tabla anticipos_aplicaciones (bridge) con grants y RLS", () => {
    const tbl = extractBaselineTable("anticipos_aplicaciones");
    expect(tbl).toContain("anticipo_id uuid NOT NULL");
    const acl = extractBaselineAclLines("anticipos_aplicaciones").join("\n");
    expect(acl).toMatch(/GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public\.anticipos_aplicaciones TO authenticated;/);
    expect(baseline).toMatch(/ALTER TABLE public\.anticipos_aplicaciones ENABLE ROW LEVEL SECURITY;/);
  });

  it("todas las policies aíslan por organización o super_admin", () => {
    const policies = [
      ...extractBaselinePolicies("anticipos_proveedor"),
      ...extractBaselinePolicies("anticipos_aplicaciones"),
    ];
    expect(policies.length).toBeGreaterThanOrEqual(4);
    for (const pol of policies) {
      expect(pol).toMatch(/organization_id|current_user_org_id|org_scope/);
    }
  });

  it("marca pagos_proveedor.es_anticipo_aplicado con default false", () => {
    const tbl = extractBaselineTable("pagos_proveedor");
    expect(tbl).toMatch(/es_anticipo_aplicado boolean DEFAULT false NOT NULL/);
  });

  it("instala el trigger trg_anticipo_saldo en anticipos_aplicaciones", () => {
    const trg = extractBaselineTrigger("trg_anticipo_saldo");
    expect(trg).toMatch(/AFTER INSERT OR DELETE OR UPDATE ON public\.anticipos_aplicaciones/);
    const recalc = extractBaselineFunction("_recalc_anticipo_saldo");
    expect(recalc.header).toContain("p_anticipo_id uuid");
  });

  it("las 3 RPCs son SECURITY DEFINER con search_path fijo", () => {
    for (const fn of [
      "registrar_anticipo_proveedor",
      "aplicar_anticipo_a_factura",
      "cancelar_anticipo_proveedor",
    ]) {
      const { header } = extractBaselineFunction(fn);
      expect(header).toContain("SECURITY DEFINER");
      expect(header).toContain("SET search_path TO 'public'");
    }
  });

  it("valida rol autorizado en cada RPC (has_role o user_roles)", () => {
    for (const fn of [
      "registrar_anticipo_proveedor",
      "aplicar_anticipo_a_factura",
      "cancelar_anticipo_proveedor",
    ]) {
      const { body } = extractBaselineFunction(fn);
      expect(body).toMatch(/'admin','admin_org','super_admin','contador','tesorero'|'admin', 'admin_org', 'super_admin', 'contador', 'tesorero'/);
      expect(body).toMatch(/LC_ANTICIPO_SIN_ROL/);
    }
  });

  it("sólo aplica anticipos vigentes y hasta el saldo disponible", () => {
    const { body } = extractBaselineFunction("aplicar_anticipo_a_factura");
    expect(body).toMatch(/v_ant\.estado NOT IN \('disponible', 'aplicado_parcial'\)/);
    expect(body).toMatch(/COALESCE\(v_ant\.saldo_disponible, 0\) < p_monto/);
    expect(body).toMatch(/LC_ANTICIPO_SIN_SALDO/);
  });

  it("bloquea cancelar anticipo con aplicaciones vivas", () => {
    const { body } = extractBaselineFunction("cancelar_anticipo_proveedor");
    expect(body).toMatch(/LC_ANTICIPO_CON_APLICACIONES/);
    expect(body).toMatch(/FROM public\.anticipos_aplicaciones\s+WHERE anticipo_id = p_id AND deleted_at IS NULL/);
  });

  it("revoca EXECUTE de PUBLIC/anon y otorga a authenticated + service_role (RPCs anticipos)", () => {
    for (const fn of [
      "registrar_anticipo_proveedor",
      "aplicar_anticipo_a_factura",
      "cancelar_anticipo_proveedor",
    ]) {
      const acl = extractBaselineAclLines(fn).join("\n");
      expect(acl).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^)]*\\) FROM PUBLIC;`));
      expect(acl).toMatch(new RegExp(`GRANT ALL ON FUNCTION public\\.${fn}\\([^)]*\\) TO authenticated;`));
      expect(acl).toMatch(new RegExp(`GRANT ALL ON FUNCTION public\\.${fn}\\([^)]*\\) TO service_role;`));
      expect(acl).not.toMatch(/TO anon;/);
    }
  });
});
