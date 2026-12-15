import { describe, expect, it } from "vitest";
import { extractBaselineAclLines, extractBaselineFunction } from "@/test/helpers/baselineSql";

const { full: sql } = extractBaselineFunction("get_exposicion_credito_cliente");
const acl = extractBaselineAclLines("get_exposicion_credito_cliente").join("\n");

describe("AUD75: exposición de crédito usa saldo canónico", () => {
  it("redondea a centavos antes de descartar el saldo cero y contar y no duplica la fórmula financiera", () => {
    expect(sql).toMatch(/v_saldo := GREATEST\(0, ROUND\(public\.saldo_factura\(f\.id\), 2\)\);\s+IF v_saldo <= 0 THEN\s+CONTINUE;\s+END IF;\s+v_facturas := v_facturas \+ 1;/);
    expect(sql).not.toContain("SUM(p.monto_aplicado_factura)");
    expect(sql).not.toContain("nc_aplicadas_en_moneda_factura");
  });

  it("preserva la conversión, los estados vivos y la validación de acceso y TC", () => {
    for (const required of ["fa.deleted_at IS NULL",
      "('Emitida','Vencida','Parcialmente pagada','Pagada')", "v_en_uso + (v_saldo * f.tc)", "LC_CREDITO_TC_INVALIDO",
      "f.tc < 5 OR f.tc > 40", "ROUND(v_en_uso, 2)"]) {
      expect(sql).toContain(required);
    }
    expect(sql).toMatch(/c\.organization_id = public\.(current_user_org_id|org_scope)\(\)|rls_tenant_scope_ok/);
    expect(acl).toMatch(/REVOKE ALL ON FUNCTION public\.get_exposicion_credito_cliente\(p_cliente_id uuid\) FROM PUBLIC;/);
    expect(acl).toMatch(/GRANT ALL ON FUNCTION public\.get_exposicion_credito_cliente\(p_cliente_id uuid\) TO authenticated;/);
    expect(acl).toMatch(/GRANT ALL ON FUNCTION public\.get_exposicion_credito_cliente\(p_cliente_id uuid\) TO service_role;/);
    expect(acl).not.toMatch(/TO anon;/);
  });
});
