/**
 * Sincroniza el check documental del checklist de Cierre con `embarque_docs_faltantes`
 * para que la pestaña Documentos (badge + lista) y `Cierre → 1. Expediente documental`
 * no se contradigan cuando aún no hay filas registradas en `embarque_documentos`.
 */
import type { CierreCheck } from "../components/cierre/CierreChecklistCard";

const REGLAS_DOCS = new Set(["docs_completos", "documentos_completos"]);

export function sincronizarCheckDocumentosCierre(
  checks: readonly CierreCheck[],
  docsFaltantes?: readonly string[],
): CierreCheck[] {
  if (!docsFaltantes || docsFaltantes.length === 0) return [...checks];
  return checks.map((c) => {
    if (!REGLAS_DOCS.has(c.regla) || !c.ok) return c;
    return {
      ...c,
      ok: false,
      detalle: { faltantes: [...docsFaltantes] },
    };
  });
}
