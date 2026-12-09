/**
 * Guardrail Fase G (v13.301.78) — grafo de transiciones de estado de embarque.
 *
 * Bloquea que futuras migraciones aflojen las aristas del ciclo de vida del
 * embarque (Bug 12 de la auditoría, Ronda 2). Verifica la migración
 * `20260718214722_*.sql`:
 *   - Funciones `transicion_embarque_valida` y `assert_transicion_embarque`.
 *   - Estados terminales/reapertura codificados (Cancelado, Cerrado→EIR).
 *   - Trigger `trg_embarque_transicion_valida` con `WHEN` y bypass.
 *   - Reescritura de `avanzar_estado_embarque` invocando el assert.
 *   - Marcador `LC_TRANSICION_INVALIDA` con HINT JSON estructurado.
 */
import { describe, it, expect } from "vitest";
import {
  extractBaselineAclLines,
  extractBaselineFunction,
  extractBaselineTrigger,
} from "@/test/helpers/baselineSql";

describe("Fase G — grafo de transiciones de estado de embarque", () => {
  const transicion = extractBaselineFunction("transicion_embarque_valida");
  const assertFn = extractBaselineFunction("assert_transicion_embarque");
  const trgFn = extractBaselineFunction("trg_fn_embarque_transicion_valida");
  const avanzar = extractBaselineFunction("avanzar_estado_embarque");
  const aclTransicion = extractBaselineAclLines("transicion_embarque_valida").join("\n");
  const aclAssert = extractBaselineAclLines("assert_transicion_embarque").join("\n");

  it("crea la función transicion_embarque_valida con firma esperada", () => {
    expect(transicion.header).toMatch(
      /CREATE FUNCTION public\.transicion_embarque_valida\(\s*p_actual public\.estado_embarque,\s*p_nuevo\s+public\.estado_embarque\s*\)/,
    );
  });

  it("crea la función assert_transicion_embarque", () => {
    expect(assertFn.header).toMatch(
      /CREATE FUNCTION public\.assert_transicion_embarque\(/,
    );
  });

  it("Cancelado es terminal (no permite salidas)", () => {
    expect(transicion.body).toMatch(/WHEN 'Cancelado'\s+THEN false/);
  });

  it("Cerrado sólo permite reapertura hacia Por liquidar o EIR", () => {
    expect(transicion.body).toMatch(/WHEN 'Cerrado'\s+THEN p_nuevo IN \('Por liquidar','EIR'\)/);
  });

  it("permite Cancelar desde cualquier estado no terminal ni Cerrado", () => {
    expect(transicion.body).toMatch(
      /IF p_nuevo = 'Cancelado' AND p_actual NOT IN \('Cancelado', 'Cerrado'\) THEN\s+RETURN true;/,
    );
  });

  it("permite idempotencia (mismo→mismo)", () => {
    expect(transicion.body).toMatch(/IF p_actual = p_nuevo THEN RETURN true;/);
  });

  it("cubre las aristas del happy path v13.303.22 (Arribo antes de En Aduana)", () => {
    const expectedEdges: Array<[string, RegExp]> = [
      ["Borrador", /WHEN 'Borrador'\s+THEN p_nuevo IN \('Confirmado'\)/],
      ["Cotización", /WHEN 'Cotización'\s+THEN p_nuevo IN \('Confirmado/],
      ["Confirmado", /WHEN 'Confirmado'\s+THEN p_nuevo IN \('En Tránsito/],
      ["En Tránsito", /WHEN 'En Tránsito'\s+THEN p_nuevo IN \('Arribo/],
      ["Arribo", /WHEN 'Arribo'\s+THEN p_nuevo IN \('En Aduana/],
      ["En Aduana", /WHEN 'En Aduana'\s+THEN p_nuevo IN \('Entregado/],
      ["Llegada", /WHEN 'Llegada'\s+THEN p_nuevo IN \('Arribo/],
      ["Entregado", /WHEN 'Entregado'\s+THEN p_nuevo IN \('EIR/],
      ["EIR", /WHEN 'EIR'\s+THEN p_nuevo IN \([^)]*'Cerrado'/],
    ];
    for (const [label, re] of expectedEdges) {
      expect(transicion.body, `arista faltante para ${label}`).toMatch(re);
    }
  });

  it("levanta LC_TRANSICION_INVALIDA con HINT JSON de 4 llaves", () => {
    expect(assertFn.body).toMatch(/RAISE EXCEPTION 'LC_TRANSICION_INVALIDA/);
    for (const key of [
      "estado_actual",
      "estado_nuevo",
      "expediente",
      "transiciones_permitidas",
    ]) {
      expect(assertFn.body, `HINT no expone ${key}`).toContain(`'${key}'`);
    }
  });

  it("instala trigger BEFORE UPDATE con WHEN y bypass", () => {
    const trg = extractBaselineTrigger("trg_embarque_transicion_valida");
    expect(trg).toMatch(/BEFORE UPDATE OF estado ON public\.embarques/);
    expect(trg).toMatch(/old\.estado IS DISTINCT FROM new\.estado/i);
    expect(trgFn.body).toMatch(
      /current_setting\('app\.bypass_transicion', true\)\s*=\s*'on'/,
    );
  });

  it("avanzar_estado_embarque invoca assert_transicion_embarque antes del UPDATE", () => {
    const idxAssert = avanzar.body.indexOf(
      "PERFORM public.assert_transicion_embarque(",
    );
    const idxUpdate = avanzar.body.search(
      /UPDATE (?:public\.)?embarques\s+SET estado = p_nuevo_estado::(?:public\.)?estado_embarque/,
    );
    expect(idxAssert).toBeGreaterThan(-1);
    expect(idxUpdate).toBeGreaterThan(idxAssert);
  });

  it("restringe EXECUTE de las funciones de transición (sin PUBLIC ni anon)", () => {
    expect(aclTransicion).toMatch(/REVOKE ALL ON FUNCTION public\.transicion_embarque_valida\([^)]*\) FROM PUBLIC;/);
    expect(aclTransicion).toMatch(/GRANT ALL ON FUNCTION public\.transicion_embarque_valida\([^)]*\) TO authenticated;/);
    expect(aclTransicion).toMatch(/GRANT ALL ON FUNCTION public\.transicion_embarque_valida\([^)]*\) TO service_role;/);
    expect(aclTransicion).not.toMatch(/TO anon;/);
    expect(aclAssert).toMatch(/REVOKE ALL ON FUNCTION public\.assert_transicion_embarque\([^)]*\) FROM PUBLIC;/);
    expect(aclAssert).toMatch(/GRANT ALL ON FUNCTION public\.assert_transicion_embarque\([^)]*\) TO service_role;/);
    expect(aclAssert).not.toMatch(/TO anon;/);
  });
});
