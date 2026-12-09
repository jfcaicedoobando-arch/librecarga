/**
 * Guardrail Fase R.7 (Bug menor B): `eliminar_embarque_completo` debe bloquear
 * la eliminación cuando existen proformas en cualquier estado vivo, incluyendo
 * `borrador`. Antes sólo contaba `estado_proforma = 'pendiente'` con
 * `estado_aprobacion <> 'borrador'`.
 */
import { describe, it, expect } from "vitest";
import { extractBaselineFunction } from "@/test/helpers/baselineSql";

describe("eliminar_embarque_completo bloquea proformas en borrador", () => {
  const { body: rpc } = extractBaselineFunction("eliminar_embarque_completo");
  const { body: collector } = extractBaselineFunction("_h14_dependencias_baja_embarque");

  it("delega al recolector vigente que incluye borradores y excluye canceladas y facturadas", () => {
    expect(rpc).toMatch(
      /v_motivos\s*:=\s*public\._h14_dependencias_baja_embarque\(p_embarque_id,\s*v_org,/,
    );
    expect(rpc).toMatch(/IF \(v_motivos->>'bloqueado'\)::boolean IS TRUE THEN/);
    expect(collector).toMatch(/public\._h14_proformas_baja_embarque\(p_embarque_id,\s*p_org\)/);
    expect(collector).toMatch(
      /FROM public\.proformas p, proforma_ids ids[\s\S]{0,240}p\.deleted_at IS NULL\s+AND COALESCE\(p\.estado_proforma, 'pendiente'\) NOT IN \('cancelada', 'facturada'\)/,
    );
    expect(collector).not.toMatch(/estado_aprobacion/);
  });
});
