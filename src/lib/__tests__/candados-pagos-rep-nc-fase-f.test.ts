/**
 * Guardrail Fase F (v13.301.75) — candados server-side de pagos, REP y NCs.
 *
 * Blinda que la última migración que introduce los 4 triggers de Fase F:
 *  - Crea `saldo_factura_bruto(uuid)` con SECURITY DEFINER y grant explícito.
 *  - Instala los 4 asserts + triggers en las tablas correctas.
 *  - Bloquea facturas Cancelada/Sustituida/Borrador en pagos y REP.
 *  - Exige `uuid_fiscal IS NOT NULL` para permitir REP.
 *  - Compara NCs contra `saldo_factura_bruto` (no `saldo_factura`, para no
 *    auto-restarse).
 *  - Detecta sobrepagos en pagos CxC (saldo negativo > 1 centavo).
 */
import { describe, it, expect } from "vitest";
import {
  extractBaselineAclLines,
  extractBaselineFunction,
  extractBaselineTrigger,
} from "@/test/helpers/baselineSql";

describe("Fase F — candados de pagos, REP y notas de crédito", () => {
  it("crea saldo_factura_bruto(uuid) STABLE + SECURITY DEFINER + GRANT", () => {
    const fn = extractBaselineFunction("saldo_factura_bruto");
    expect(fn.header).toMatch(/FUNCTION public\.saldo_factura_bruto\(p_factura_id uuid\)[\s\S]*STABLE[\s\S]*SECURITY DEFINER/);
    const acl = extractBaselineAclLines("saldo_factura_bruto").join("\n");
    expect(acl).toMatch(/REVOKE ALL ON FUNCTION public\.saldo_factura_bruto\(p_factura_id uuid\) FROM PUBLIC;/);
    expect(acl).toMatch(/GRANT ALL ON FUNCTION public\.saldo_factura_bruto\(p_factura_id uuid\) TO authenticated;/);
    expect(acl).toMatch(/GRANT ALL ON FUNCTION public\.saldo_factura_bruto\(p_factura_id uuid\) TO service_role;/);
  });

  it("saldo_factura_bruto excluye Cancelada/Sustituida/Borrador (devuelve 0)", () => {
    const { body: bruto } = extractBaselineFunction("saldo_factura_bruto");
    expect(bruto).toMatch(/RETURN public\._saldo_factura_calc\(p_factura_id\);/);
    const { body: calc } = extractBaselineFunction("_saldo_factura_calc");
    expect(calc).toMatch(/IF v_estado IN \('Cancelada', 'Sustituida'\) THEN RETURN 0;/);
  });

  it("instala zz_pago_factura_viva en pagos_factura (BEFORE INSERT OR UPDATE)", () => {
    const trg = extractBaselineTrigger("zz_pago_factura_viva");
    expect(trg).toMatch(/BEFORE INSERT OR UPDATE ON public\.pagos_factura[\s\S]*assert_factura_viva_para_pago/);
  });

  it("assert_factura_viva_para_pago bloquea los 3 estados no vivos", () => {
    const { body } = extractBaselineFunction("assert_factura_viva_para_pago");
    expect(body).toMatch(/IN \('Cancelada','Sustituida','Borrador'\)[\s\S]{0,200}LC_PAGO_FACTURA_NO_VIVA/);
  });

  it("assert_factura_viva_para_pago detecta sobrepagos con saldo disponible menos pagos vivos y NCs", () => {
    const { body } = extractBaselineFunction("assert_factura_viva_para_pago");
    expect(body).toMatch(/public\.nc_aplicadas_en_moneda_factura\(NEW\.factura_id\)/);
    expect(body).toMatch(/LC_PAGO_SOBREPAGO/);
    expect(body).toMatch(/v_saldo_post < -0\.005/);
  });

  it("instala trg_pago_proveedor_factura_viva sobre pagos_proveedor con estado Cancelada", () => {
    const trg = extractBaselineTrigger("trg_pago_proveedor_factura_viva");
    expect(trg).toMatch(/BEFORE INSERT OR UPDATE ON public\.pagos_proveedor/);
    const { body } = extractBaselineFunction("assert_proveedor_factura_viva_para_pago");
    expect(body).toMatch(/v_estado = 'Cancelada'[\s\S]{0,120}LC_PAGO_CXP_NO_VIVA/);
  });

  it("instala trg_pago_factura_rep_viva sobre pagos_factura acotado a las columnas de REP", () => {
    const trg = extractBaselineTrigger("trg_pago_factura_rep_viva");
    expect(trg).toMatch(
      /BEFORE INSERT OR UPDATE OF uuid_rep, estado_rep, facturapi_rep_id(?:, factura_id, organization_id)? ON public\.pagos_factura/,
    );
  });

  it("assert_factura_viva_para_rep exige uuid_fiscal IS NOT NULL y estados vivos", () => {
    const { body } = extractBaselineFunction("assert_factura_viva_para_rep");
    expect(body).toMatch(/LC_REP_FACTURA_SIN_TIMBRAR/);
    expect(body).toMatch(/v_uuid_fiscal IS NULL/);
    expect(body).toMatch(/IN \('Cancelada','Sustituida','Borrador'\)[\s\S]{0,200}LC_REP_FACTURA_NO_VIVA/);
  });

  it("instala trg_nc_no_excede_saldo sobre factura_notas_credito y compara contra saldo_factura_bruto", () => {
    const trg = extractBaselineTrigger("trg_nc_no_excede_saldo");
    expect(trg).toMatch(/BEFORE INSERT OR UPDATE ON public\.factura_notas_credito/);
    const { body } = extractBaselineFunction("assert_nc_no_excede_saldo");
    expect(body).toMatch(/saldo_factura_bruto\(NEW\.factura_id\)/);
    expect(body).toMatch(/LC_NC_EXCEDE_SALDO/);
  });

  it("assert_nc_no_excede_saldo excluye la NC en curso al sumar previas (evita auto-restarse)", () => {
    const { body } = extractBaselineFunction("assert_nc_no_excede_saldo");
    expect(body).toMatch(/nc\.id <> COALESCE\(NEW\.id/);
  });

  it("guarda de pago usa WHEN (NEW.deleted_at IS NULL) para no re-validar soft-deletes", () => {
    const trgCxc = extractBaselineTrigger("zz_pago_factura_viva");
    const trgCxp = extractBaselineTrigger("trg_pago_proveedor_factura_viva");
    expect(trgCxc).toMatch(/WHEN \(\(new\.deleted_at IS NULL\)\)/i);
    expect(trgCxp).toMatch(/WHEN \(\(new\.deleted_at IS NULL\)\)/i);
  });
});

describe("Fase F hotfix v13.301.76 — early-exit del guard de REP", () => {
  it("early-exit depende sólo de uuid_rep + facturapi_rep_id (no de estado_rep)", () => {
    const { body } = extractBaselineFunction("assert_factura_viva_para_rep");
    expect(body).toMatch(
      /IF NEW\.uuid_rep IS NULL AND NEW\.facturapi_rep_id IS NULL THEN\s+RETURN NEW;\s+END IF;/,
    );
    expect(body).not.toMatch(/estado_rep IN \(''/);
  });

  it("trigger trg_pago_factura_rep_viva tiene WHEN clause que corta antes de invocar la función", () => {
    const trg = extractBaselineTrigger("trg_pago_factura_rep_viva");
    expect(trg).toMatch(
      /WHEN \(\(\(new\.uuid_rep IS NOT NULL\) OR \(new\.facturapi_rep_id IS NOT NULL\)\)\)/i,
    );
  });
});
