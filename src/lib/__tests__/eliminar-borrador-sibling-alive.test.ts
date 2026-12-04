/**
 * Guardrail v13.301.71 (Fase C, Bug 3 + H7): la RPC
 * `eliminar_factura_borrador` debe (a) resolver proformas vía
 * `conceptos_factura.proforma_id_origen` — NO vía `bitacora_actividad` — y
 * (b) sólo revertir una proforma a `pendiente` si no existe otra factura
 * viva consumiéndola (sibling-alive check).
 */
import { describe, it, expect } from "vitest";
import { extractBaselineFunction } from "@/test/helpers/baselineSql";

describe("eliminar_factura_borrador — Fase C (Bug 3 + H7)", () => {
  const { body } = extractBaselineFunction("eliminar_factura_borrador");

  it("existe al menos una migración que redefine eliminar_factura_borrador", () => {
    expect(body.length).toBeGreaterThan(0);
  });

  it("lee conceptos_factura.proforma_id_origen (fuente autoritativa)", () => {
    expect(body).toMatch(/conceptos_factura[\s\S]{0,300}proforma_id_origen/i);
  });

  it("NO usa bitacora_actividad como fuente de proformas (H7)", () => {
    // El cuerpo de la función no debe leer bitacora_actividad. Escrituras
    // (INSERT INTO bitacora_actividad ...) al final del flujo sí son válidas.
    const lecturas = body.match(/FROM\s+public\.bitacora_actividad/gi);
    expect(lecturas).toBeNull();
  });

  it("aplica sibling-alive check contra facturas vivas distintas al borrador", () => {
    // Debe filtrar por estado vivo y excluir la propia factura eliminada.
    expect(body).toMatch(
      /NOT\s+IN\s*\(\s*'Cancelada'[\s\S]{0,60}'Sustituida'/i,
    );
    expect(body).toMatch(/f\.id\s*<>\s*p_factura_id/i);
  });

  it("registra proformas revertidas y conservadas por sibling en bitácora", () => {
    expect(body).toMatch(/proformas_revertidas/);
    expect(body).toMatch(/proformas_conservadas_por_sibling/);
  });

  it("da de baja lógica los conceptos antes del padre, sin DELETE físico", () => {
    expect(body).not.toMatch(/DELETE\s+FROM\s+public\.(?:facturas|conceptos_factura)/i);
    const conceptos = body.indexOf("UPDATE public.conceptos_factura");
    const factura = body.indexOf("UPDATE public.facturas");
    expect(conceptos).toBeGreaterThan(-1);
    expect(factura).toBeGreaterThan(conceptos);
    expect(body.slice(conceptos, factura)).toMatch(/deleted_at = now\(\), deleted_by = auth.uid\(\)/);
    expect(body.slice(factura)).toMatch(/deleted_at = now\(\), deleted_by = auth.uid\(\)/);
  });

  it("bloquea emisión pendiente y serializa los reintentos del borrador", () => {
    expect(body).toMatch(/WHERE id = p_factura_id FOR UPDATE/);
    expect(body).toMatch(/IF v_factura.deleted_at IS NOT NULL THEN\s+RETURN/);
    expect(body).toContain("v_factura.facturapi_pendiente_id IS NOT NULL");
    expect(body).toContain("v_factura.snapshot_emision IS NOT NULL");
  });
});
