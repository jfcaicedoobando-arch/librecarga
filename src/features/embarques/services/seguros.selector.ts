/**
 * Selector de facturas elegibles para pólizas de seguro (hallazgo 148).
 * Re-exportado desde `./seguros`.
 */
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import type { Moneda } from "@/types/db";
import {
  normalizarPrimaSeguro,
  SEGURO_FACTURA_SELECTOR_ENABLED,
  SEGURO_FACTURA_SELECTOR_ERROR,
} from "../domain/seguroFacturaSelector";

const facturaSeguroSchema = z.object({
  id: z.string().uuid(),
  folio_interno: z.string().nullable(),
  proveedor_nombre: z.string().nullable(),
  subtotal: z.string().regex(/^-?\d+(?:\.\d+)?$/),
  moneda: z.string(),
}).strict();

const facturaSeguroCursorSchema = z.object({
  fecha_emision: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  id: z.string().uuid(),
}).strict();

const facturasSeguroPageSchema = z.object({
  items: z.array(facturaSeguroSchema),
  next_cursor: facturaSeguroCursorSchema.nullable(),
}).strict();

export type FacturaSeguroElegible = z.infer<typeof facturaSeguroSchema>;
export type FacturasSeguroCursor = z.infer<typeof facturaSeguroCursorSchema>;
export type FacturasSeguroPage = z.infer<typeof facturasSeguroPageSchema>;

export interface FacturasSeguroRequest {
  embarqueId: string;
  prima: number | string;
  moneda: Moneda;
  seguroId?: string | null;
  cursor?: FacturasSeguroCursor | null;
  limit?: number;
}

function selectorRpcArgs(input: FacturasSeguroRequest) {
  const prima = normalizarPrimaSeguro(input.prima);
  const limit = input.limit ?? 25;
  if (!SEGURO_FACTURA_SELECTOR_ENABLED || prima === null ||
      !["MXN", "USD", "EUR"].includes(input.moneda) ||
      !Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error();
  return {
    p_embarque_id: input.embarqueId,
    p_prima: prima,
    p_moneda: input.moneda,
    p_seguro_id: input.seguroId ?? null,
    p_limit: limit,
    p_cursor_fecha: input.cursor?.fecha_emision ?? null,
    p_cursor_id: input.cursor?.id ?? null,
  };
}

function parseSelectorPage(data: unknown, limit: number, previous?: FacturasSeguroCursor | null): FacturasSeguroPage {
  const page = facturasSeguroPageSchema.parse(data);
  const cursor = page.next_cursor;
  if (page.items.length > limit || new Set(page.items.map((item) => item.id)).size !== page.items.length ||
      (cursor && (cursor.id !== page.items.at(-1)?.id ||
        (cursor.id === previous?.id && cursor.fecha_emision === previous.fecha_emision)))) {
    throw new Error();
  }
  return page;
}

/** Narrow, server-authoritative contract. No table-query fallback or financial arithmetic. */
export async function fetchFacturasSeguroElegibles(
  input: FacturasSeguroRequest,
  signal?: AbortSignal,
): Promise<FacturasSeguroPage> {
  try {
    const args = selectorRpcArgs(input);
    // SAFE-CAST: this disabled candidate RPC is not in the generated deployed
    // schema yet. Its narrow response is runtime-validated before use.
    const request = supabase.rpc("seguro_facturas_elegibles" as never, args as never);
    const { data, error } = await (signal ? request.abortSignal(signal) : request);
    if (error || signal?.aborted) throw new Error();
    return parseSelectorPage(data, args.p_limit, input.cursor);
  } catch {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    // Missing RPC, disabled release, denied context, timeout, malformed response:
    // one recoverable error. Never leak SQL diagnostics or claim an empty page.
    throw new Error(SEGURO_FACTURA_SELECTOR_ERROR);
  }
}
