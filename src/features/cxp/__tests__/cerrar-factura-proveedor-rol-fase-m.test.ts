/**
 * Guardrail Fase M (v13.301.84) — Bug 20.
 *
 * Blinda que `cerrar_factura_proveedor_sin_pago` exige uno de los roles
 * autorizados (admin, admin_org, contador, tesorero) además de la membresía
 * de organización. Rechaza operador, vendedor, viewer, customer_service y
 * auxiliar_contable, que sólo capturan.
 */
import { describe, it, expect } from "vitest";
import { extractBaselineAclLines, extractBaselineFunction } from "@/test/helpers/baselineSql";

describe("Fase M — cerrar_factura_proveedor_sin_pago exige rol autorizado", () => {
  const { body: fnBody } = extractBaselineFunction("cerrar_factura_proveedor_sin_pago");
  const acl = extractBaselineAclLines("cerrar_factura_proveedor_sin_pago").join("\n");

  it("levanta LC_CERRAR_FACTURA_SIN_ROL cuando no hay rol autorizado", () => {
    expect(fnBody).toMatch(/LC_CERRAR_FACTURA_SIN_ROL/);
    expect(fnBody).toMatch(/ERRCODE = '42501'/);
  });

  it("acepta admin, admin_org, contador, tesorero y super_admin como bypass", () => {
    const roleGate = fnBody.match(/has_any_role_in_org_exact\([\s\S]*?ARRAY\[([^\]]+)\]/);
    expect(roleGate).not.toBeNull();
    const roles = roleGate?.[1] ?? "";
    for (const rol of ["admin", "admin_org", "contador", "tesorero", "super_admin"]) {
      expect(roles, `debe reconocer el rol ${rol}`).toContain(`'${rol}'`);
    }
  });

  it("NO acepta operador, vendedor, viewer, customer_service ni auxiliar_contable", () => {
    for (const rol of [
      "operador",
      "vendedor",
      "viewer",
      "customer_service",
      "auxiliar_contable",
    ]) {
      expect(fnBody, `no debería listar el rol ${rol}`).not.toContain(`'${rol}'`);
    }
  });

  it("registra el rol ejecutor en la bitácora", () => {
    expect(fnBody).toMatch(/'rol_ejecutor',\s*v_rol_ejecutor/);
  });

  it("registra el ajuste sin inventar un tipo de cambio cero", () => {
    expect(fnBody).toMatch(/v_org,\s*p_factura_id,\s*public\.fecha_negocio_mx\(\),\s*v_saldo,\s*v_moneda,\s*NULL,/);
  });

  it("conserva REVOKE FROM PUBLIC + GRANT authenticated", () => {
    expect(acl).toMatch(
      /REVOKE ALL ON FUNCTION public\.cerrar_factura_proveedor_sin_pago\([^)]*\) FROM PUBLIC;/,
    );
    expect(acl).toMatch(
      /GRANT ALL ON FUNCTION public\.cerrar_factura_proveedor_sin_pago\([^)]*\) TO authenticated;/,
    );
    expect(acl).toMatch(
      /GRANT ALL ON FUNCTION public\.cerrar_factura_proveedor_sin_pago\([^)]*\) TO service_role;/,
    );
    expect(acl).not.toMatch(/TO anon;/);
  });
});
