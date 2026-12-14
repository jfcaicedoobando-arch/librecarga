export interface GeminiExtracted {
  invoice_number: string;
  invoice_number_confidence: string;
  issue_date: string;
  currency: string;
  exchange_rate_usd: number;
  subtotal: number;
  tax_total: number;
  retention_total: number;
  total: number;
  supplier_name: string;
  supplier_tax_id: string;
  customer_name: string;
  customer_tax_id: string;
  line_items: Array<{ description: string; quantity?: number; unit_price?: number; amount: number; tax?: number }>;
  categoria_id: string;
  notas: string;
}

/** Texto recortado y sin espacios sobrantes (nunca `undefined`). */
function txt(v: unknown, max = 500): string {
  return String(v ?? "").trim().slice(0, max);
}

/** Número seguro: cualquier valor no numérico cae a 0. */
function num(v: unknown): number {
  return Number(v) || 0;
}

function normalizeLineItems(items: unknown): GeminiExtracted["line_items"] {
  if (!Array.isArray(items)) return [];
  return items.filter(object).map((l) => ({
    description: txt(l.description, 500),
    quantity: num(l.quantity) || undefined,
    unit_price: num(l.unit_price) || undefined,
    amount: num(l.amount),
    tax: num(l.tax),
  }));
}

export function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function parseInvoiceArguments(input: unknown): GeminiExtracted {
  const invalid = () => Object.assign(new Error("La extracción de la factura es inválida"), { status: 502 });
  if (typeof input !== "string") throw invalid();
  let raw: unknown;
  try { raw = JSON.parse(input); } catch { throw invalid(); }
  if (!object(raw) || !Array.isArray(raw.line_items) ||
    !["invoice_number","invoice_number_confidence","issue_date","currency","supplier_name","categoria_id","notas"]
      .every(key => typeof raw[key] === "string") ||
    !["subtotal","tax_total","total"].every(key => Number.isFinite(raw[key])) ||
    !["exchange_rate_usd","retention_total"].every(key => raw[key] == null || Number.isFinite(raw[key])) ||
    !raw.line_items.every(row => object(row) && typeof row.description === "string" && Number.isFinite(row.amount) &&
      ["quantity","unit_price","tax"].every(key => row[key] == null || Number.isFinite(row[key])))) throw invalid();
  const currency = txt(raw.currency).toUpperCase();
  if (currency && !["USD","MXN","EUR"].includes(currency)) throw invalid();
  return normalize(raw);
}

function normalize(a: Record<string, unknown>): GeminiExtracted {
  const confianza = txt(a.invoice_number_confidence ?? "baja", 10).toLowerCase();
  return {
    invoice_number: txt(a.invoice_number, 100),
    invoice_number_confidence: confianza === "alta" ? "alta" : "baja",
    issue_date: txt(a.issue_date, 10),
    currency: txt(a.currency ?? "USD", 3).toUpperCase(),
    exchange_rate_usd: num(a.exchange_rate_usd),
    subtotal: num(a.subtotal),
    tax_total: num(a.tax_total),
    retention_total: num(a.retention_total),
    total: num(a.total),
    supplier_name: txt(a.supplier_name, 300),
    supplier_tax_id: txt(a.supplier_tax_id, 50),
    customer_name: txt(a.customer_name, 300),
    customer_tax_id: txt(a.customer_tax_id, 50),
    line_items: normalizeLineItems(a.line_items),
    categoria_id: txt(a.categoria_id, 64),
    notas: txt(a.notas, 300),
  };
}
