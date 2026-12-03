/**
 * Guardrail v13.307.14 — Liberación del folio interno de facturas de proveedor
 * al hacer soft-delete de la última factura activa.
 *
 * Blinda que la migración incluya el trigger `trg_liberar_folio_proveedor_factura`
 * y la función que baja `folio_secuencias.ultimo_numero` al MAX de folios vivos
 * SÓLO cuando no queden folios activos mayores (reusar sólo si borraste la última).
 */
import { describe, it, expect } from "vitest";
import {
  extractBaselineFunction,
  extractBaselineTrigger,
} from "@/test/helpers/baselineSql";

describe("Folio interno CxP — liberación al soft-delete (v13.307.14)", () => {
  const { full: sql } = extractBaselineFunction("tg_liberar_folio_proveedor_factura");

  it("define la función como SECURITY DEFINER con search_path fijo", () => {
    expect(sql).toMatch(
      /CREATE FUNCTION public\.tg_liberar_folio_proveedor_factura[\s\S]*?SECURITY DEFINER[\s\S]*?SET search_path TO 'public'/,
    );
  });

  it("sólo se activa cuando deleted_at pasa de NULL a un valor", () => {
    expect(sql).toMatch(/IF NEW\.deleted_at IS NULL OR OLD\.deleted_at IS NOT NULL THEN[\s\S]*?RETURN NEW;/);
  });

  it("calcula MAX de folios vivos filtrando por deleted_at IS NULL", () => {
    expect(sql).toMatch(/FROM public\.proveedor_facturas[\s\S]*?deleted_at IS NULL/);
  });

  it("nunca decrementa por debajo del MAX vivo (reusar sólo si borraste la última)", () => {
    expect(sql).toMatch(/ultimo_numero\s*>\s*v_max_vivo/);
  });

  it("registra el trigger AFTER UPDATE OF deleted_at con guard DISTINCT FROM", () => {
    const trg = extractBaselineTrigger("trg_liberar_folio_proveedor_factura");
    expect(trg).toMatch(
      /AFTER UPDATE OF deleted_at ON public\.proveedor_facturas[\s\S]*?old\.deleted_at IS DISTINCT FROM new\.deleted_at/i,
    );
  });
});
