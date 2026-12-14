import { huellaDefinicion, type indexarMigraciones } from "./replayMirror";
import { normalizeSql } from "./replayMirrorSql";

const migration = "0178_duplicar_cotizacion_folio_prospecto.sql";
const signature = "duplicar_cotizacion(uuid)";
const preimage = "e048a9ee3494a614edcf5d27b102aa0f96f768c65d4dd2c1c7c2565c815a174b";

/** El historial aislado ya verificó el SHA de 0178. Modela sólo su replace literal. */
export function aplicarFolioProspecto(index: ReturnType<typeof indexarMigraciones>, history: ReadonlyMap<string, string>) {
  const sql = history.get(migration);
  const previous = index.get(signature);
  if (!previous || previous.migracion !== "20260930233000_cotizacion_aerea_peso_fisico_y_volumen.sql"
    || huellaDefinicion(previous.definicion) !== preimage) {
    throw new Error("0178: cambió la preimagen de duplicar_cotizacion");
  }
  const replacement = sql?.match(/d := replace\(d, '([^']+)',\s*'([^']+)'\);/);
  if (!replacement) throw new Error("0178: falta el reemplazo revisado");
  const parts: string[] = JSON.parse(previous.definicion.cuerpo);
  const before = normalizeSql(replacement[1]);
  if (parts.length !== 3 || !before || parts[1].split(before).length !== 2) {
    throw new Error("0178: se esperaba una única asignación de folio");
  }
  parts[1] = parts[1].replace(before, () => normalizeSql(replacement[2]));
  index.set(signature, { migracion: migration, definicion: { ...previous.definicion, cuerpo: JSON.stringify(parts) } });
}
