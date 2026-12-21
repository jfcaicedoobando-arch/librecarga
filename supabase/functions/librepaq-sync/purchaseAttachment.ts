import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { MAX_PDF, pdfSupport } from "./pdf.ts";

export const isPurchase = (kind: string) => kind === "purchase" || kind === "purchase_credit";

function purchasePath(value: unknown, org: string, kind: string, source: string): string | null {
  if (typeof value !== "string" || !isPurchase(kind)) return null;
  // Sólo se utiliza la clave de Storage, incluso para una URL histórica.
  const path =
    value.replace(/^https?:\/\/[^/]+\/storage\/v1\/object\/(?:sign|public|authenticated)\/facturas\//i, "")
      .split("?")[0];
  const parts = path.split("/");
  const [tenant, folder, document, filename] = parts;
  if (
    parts.length !== 4 || tenant !== org || document !== source ||
    folder !== (kind === "purchase" ? "cfdi" : "nc")
  ) return null;
  if (!filename || /[\\%#]/.test(path) || Array.from(path).some((c) => c.charCodeAt(0) < 32)) return null;
  return /^.+\.pdf$/i.test(filename) ? path : null;
}

function missing(error: { message: string; statusCode?: string | number; status?: number }): boolean {
  return Number(error.statusCode ?? error.status) === 404 ||
    /(?:not[_ ]found|does not exist)/i.test(error.message);
}

export async function purchaseAttachment(
  db: SupabaseClient,
  org: string,
  kind: string,
  source: string,
  stored: unknown,
) {
  const path = purchasePath(stored, org, kind, source);
  if (!path) return null;
  const bucket = db.storage.from("facturas");
  const meta = await bucket.info(path);
  if (meta.error) {
    if (missing(meta.error)) return null;
    throw new Error("No se pudo consultar el respaldo de la compra extranjera");
  }
  if (meta.data?.size !== undefined && (meta.data.size === 0 || meta.data.size > MAX_PDF)) return null;
  const { data: pdf, error } = await bucket.download(path, {}, { cache: "no-store" });
  if (error) {
    if (missing(error)) return null;
    throw new Error("No se pudo leer el respaldo de la compra extranjera");
  }
  const support = pdf && await pdfSupport(pdf);
  return pdf && support ? { pdf, support } : null;
}
