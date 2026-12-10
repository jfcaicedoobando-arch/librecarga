/**
 * Guardrail Fase H (v13.301.79) — recálculo seguro de demoras.
 *
 * Blinda que la última migración que redefine `calcular_demoras_embarque`:
 *  - Adquiere `pg_advisory_xact_lock` por embarque.
 *  - Levanta `LC_DEMORAS_BLOQUEADAS` cuando hay conceptos en proforma/facturados o
 *    con match en `proveedor_facturas_conceptos`.
 *  - Filtra bloqueo por `estado_facturacion IN ('en_proforma','facturado')`.
 *  - Hace soft-delete y conserva la fecha de las filas que ya estaban en la papelera — no `DELETE FROM ... origen = 'demoras_auto'`.
 *  - Lee la moneda del costo desde `costeo_navieras_condiciones.moneda_demoras` en vez
 *    de hardcodear `'USD'::moneda` en el INSERT de `conceptos_costo`.
 *  - Mantiene el GRANT restrictivo (`authenticated`, `service_role`).
 */
import { describe, it, expect } from "vitest";
import { extractBaselineAclLines, extractBaselineFunction } from "@/test/helpers/baselineSql";

describe("Fase H — demoras seguras", () => {
  const { body: sql } = extractBaselineFunction("calcular_demoras_embarque");
  const acl = extractBaselineAclLines("calcular_demoras_embarque").join("\n");

  it("adquiere pg_advisory_xact_lock por embarque", () => {
    expect(sql).toMatch(/pg_advisory_xact_lock\(hashtext\(p_embarque_id::text\)\)/);
  });

  it("levanta LC_DEMORAS_BLOQUEADAS con HINT jsonb", () => {
    expect(sql).toMatch(/LC_DEMORAS_BLOQUEADAS/);
    expect(sql).toMatch(/conceptos_venta_bloqueados/);
    expect(sql).toMatch(/conceptos_costo_bloqueados/);
  });

  it("filtra bloqueo por estado_facturacion en proforma/facturado", () => {
    expect(sql).toMatch(/estado_facturacion[^;]*IN[^)]*'en_proforma'[^)]*'facturado'/s);
  });

  it("valida bloqueo por CxP vía proveedor_facturas_conceptos", () => {
    expect(sql).toMatch(/proveedor_facturas_conceptos[\s\S]*concepto_costo_id\s*=\s*cc\.id/);
  });

  it("usa soft-delete en conceptos_costo y conceptos_venta (no DELETE crudo)", () => {
    for (const tabla of ["conceptos_costo", "conceptos_venta"]) {
      const escrituras = sql.split(";").filter((stmt) => stmt.includes("UPDATE public." + tabla));
      const archivo = escrituras.find((stmt) => /deleted_at\s*=\s*(?:now\(\)|COALESCE\(deleted_at,\s*now\(\)\))/.test(stmt));
      expect(archivo).toMatch(/origen\s*=\s*'demoras_auto'/);
    }
    expect(sql).not.toMatch(/DELETE\s+FROM\s+public\.conceptos_(costo|venta)/i);
  });

  it("lee moneda desde costeo_navieras_condiciones.moneda_demoras (no hardcode)", () => {
    expect(sql).toMatch(/moneda_demoras/);
    expect(sql).toMatch(/COALESCE\(v_moneda_tier,'USD'\)::(?:public\.)?moneda/);
  });

  it("mantiene GRANT restrictivo (authenticated, service_role)", () => {
    expect(acl).toMatch(/REVOKE ALL ON FUNCTION public\.calcular_demoras_embarque\([^)]*\) FROM PUBLIC;/);
    expect(acl).toMatch(/GRANT ALL ON FUNCTION public\.calcular_demoras_embarque\([^)]*\) TO authenticated;/);
    expect(acl).toMatch(/GRANT ALL ON FUNCTION public\.calcular_demoras_embarque\([^)]*\) TO service_role;/);
    expect(acl).not.toMatch(/TO anon;/);
  });
});
