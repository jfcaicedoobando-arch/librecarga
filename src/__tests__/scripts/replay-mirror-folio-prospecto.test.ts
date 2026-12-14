// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readIsolatedDrizzleReplay } from "../../../scripts/ci/drizzle-history/control.mjs";
import { auditarIndiceReplayMirror, indexarMigraciones } from "../../../scripts/lib/replayMirror";
import { aplicarFolioProspecto } from "../../../scripts/lib/replayMirrorFolioProspecto";

const original = "20260930233000_cotizacion_aerea_peso_fisico_y_volumen.sql";
const patch = "0178_duplicar_cotizacion_folio_prospecto.sql";
const mirror = "supabase/schema/cotizaciones/duplicar_cotizacion.sql";
const read = (file: string) => readFileSync(file, "utf8");
const history = readIsolatedDrizzleReplay();
const index = () => indexarMigraciones(new Map([[original, read("supabase/migrations/" + original)]]));

describe("reconstrucción aislada de 0178", () => {
  it("reproduce el folio de prospecto y conserva el de cliente sin tocar el resto de la función", () => {
    const result = index();
    const mirrors = new Map([[mirror, read(mirror)]]);
    expect(auditarIndiceReplayMirror(mirrors, result, []).violaciones).toHaveLength(1);
    aplicarFolioProspecto(result, history);
    expect(auditarIndiceReplayMirror(mirrors, result, []).violaciones).toEqual([]);
    expect(() => aplicarFolioProspecto(result, history)).toThrow(/preimagen/);
  });

  it("rechaza una fuente ausente o una asignación que no está en la preimagen", () => {
    expect(() => aplicarFolioProspecto(index(), new Map())).toThrow(/reemplazo/);
    const changed = history.get(patch)!.replaceAll("v_folio :=", "otro_folio :=");
    expect(() => aplicarFolioProspecto(index(), new Map([[patch, changed]]))).toThrow(/única asignación/);
  });
});
