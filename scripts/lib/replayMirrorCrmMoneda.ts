import { huellaDefinicion, type indexarMigraciones } from "./replayMirror";
import { normalizeSql } from "./replayMirrorSql";

type Index = ReturnType<typeof indexarMigraciones>;

const MIGRACION = "0124_crm_vincular_adopta_moneda_oportunidad_vacia.sql";
const FIRMA = "crm_vincular_cotizacion(uuid,jsonb,uuid,uuid)";
const PREIMAGEN = "d51e394f45add0f8c0e2c6c7a8c69ceb055b233aa1a37cbc3e350a5ba145f01d";

/** Modela el reemplazo de 0124 a partir de su SQL aislado y la función anterior. */
export function aplicarReplayMirrorCrmMoneda(index: Index, history: ReadonlyMap<string, string>): void {
  const sql = history.get(MIGRACION);
  const previous = index.get(FIRMA);
  if (!sql || !previous || huellaDefinicion(previous.definicion) !== PREIMAGEN) {
    throw new Error("CRM 0124: falta el origen revisado o cambió la preimagen");
  }

  const replacement = sql.match(/v_old text := '([^']+)';\s*v_new text := \$n\$([\s\S]*?)\$n\$;/);
  if (!replacement) throw new Error("CRM 0124: falta el reemplazo revisado");

  const before = normalizeSql(replacement[1]);
  const parts: string[] = JSON.parse(previous.definicion.cuerpo);
  if (parts.length !== 3 || !before || parts[1].split(before).length !== 3) {
    throw new Error("CRM 0124: se esperaban dos sitios de reemplazo");
  }

  parts[1] = parts[1].replaceAll(before, () => normalizeSql(replacement[2]));
  index.set(FIRMA, { migracion: MIGRACION, definicion: { ...previous.definicion, cuerpo: JSON.stringify(parts) } });
}
