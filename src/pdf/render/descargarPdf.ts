/**
 * Renderiza un Document de @react-pdf/renderer a Blob y dispara la descarga.
 * Reemplaza el flujo legacy `window.open + window.print()`.
 *
 * P12 (perf 2026-07-25): `@react-pdf/renderer` (~1.4 MB) se importa vía
 * `dynamic import` para que solo entre al bundle cuando el usuario dispara
 * una descarga. El `type DocumentProps` se importa como `type-only` para no
 * arrastrar runtime al chunk que consume esta función.
 */
import type { DocumentProps } from "@react-pdf/renderer";
import * as Sentry from "@sentry/react";
import type { ReactElement } from "react";
import { descargarBlob } from "@/lib/downloadBlob";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";

const SAFE_DOC_PREFIXES = ["estado-de-cuenta", "cotizacion", "proforma", "rentabilidad"] as const;

function extractSafeDocPrefix(finalName: string): string {
  const lower = finalName.toLowerCase();
  const matched = SAFE_DOC_PREFIXES.find((p) => lower.includes(p));
  if (matched) return matched;
  return (finalName.split(/[-_.]/)[0] || "pdf").slice(0, 24);
}

export async function descargarPdf(
  elemento: ReactElement<DocumentProps>,
  nombreArchivo: string,
): Promise<void> {
  const scope = captureAuthOperationScope();
  const finalName = nombreArchivo.endsWith(".pdf") ? nombreArchivo : `${nombreArchivo}.pdf`;
  const prefix = extractSafeDocPrefix(finalName);
  const { pdf } = await import("@react-pdf/renderer");
  scope.assertCurrent();
  await Sentry.startSpan(
    { name: "pdf.render", op: "pdf", attributes: { prefix } },
    async (span) => {
      const blob = await pdf(elemento).toBlob();
      const sizeKb = Math.round(blob.size / 1024);
      span?.setAttribute("size_kb", sizeKb);
      // P3: métrica agregable de negocio (sin nombre de cliente/RFC, sólo prefijo).
      try {
        Sentry.metrics?.distribution?.("pdf.size_kb", sizeKb, {
          unit: "kilobyte",
          attributes: { prefix },
        });
      } catch { /* metrics es best-effort, no romper la descarga */ }
      scope.assertCurrent();
      descargarBlob(blob, finalName);
    },
  );
}
