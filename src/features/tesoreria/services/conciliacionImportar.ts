/**
 * Importación de movimientos bancarios (extraído de `conciliacion.ts`, Power of 10).
 * Upsert por (cuenta_id, hash_dedupe): reporta nuevas vs duplicadas y deja
 * constancia en bitácora incluso cuando la carga queda incompleta.
 */
import { supabase } from "@/integrations/supabase/client";
import type { TablesInsert } from "@/integrations/supabase/types";
import type { MovimientoParseado } from "@/features/tesoreria/domain/import/bbva";
import { leerDuplicadosImportacion } from "./duplicadosImportacion";
import { toDbJson } from "@/lib/supabase/cast";
import { bitacoraImportarMovimientos } from "./conciliacionBitacora";
import { esEgresoConciliado, huellaEspejoImportacion, type FilaRevisionImportacion } from "@/features/tesoreria/domain/import/revisionImportacion";

export interface ImportarResultado {
  total: number;
  nuevos: number;
  duplicados: number;
  vinculados?: number;
}

/**
 * MNY: la importación inserta por trozos. Si un trozo posterior falla, los
 * anteriores YA quedaron guardados: el error informa cuántos se guardaron y
 * cuántos faltan, para que el usuario pueda volver a cargar el mismo archivo
 * (los guardados se detectan como duplicados y no se repiten).
 */
export class ImportacionParcialError extends Error {
  readonly code = "LC_IMPORTACION_PARCIAL" as const;
  constructor(
    readonly guardados: number,
    readonly faltantes: number,
    readonly causa?: unknown,
    readonly vinculados = 0,
  ) {
    super(
      (vinculados > 0
        ? `Importación incompleta: se guardaron ${guardados} movimientos nuevos, se vincularon ${vinculados} movimientos internos y quedaron ${faltantes} nuevos pendientes. `
        : `Importación incompleta: se guardaron ${guardados} movimientos y faltaron ${faltantes}. `) +
        "Vuelve a cargar el mismo archivo: los ya guardados se reconocen como duplicados y no se repiten.",
    );
    this.name = "ImportacionParcialError";
  }
}

const CHUNK = 500;

const trocear = <T,>(arr: T[]): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += CHUNK) out.push(arr.slice(i, i + CHUNK));
  return out;
};

function filasParaAbsorcion(payload: TablesInsert<"bbva_movimientos">[], movimientos: MovimientoParseado[], revision?: FilaRevisionImportacion[]) {
  if (!revision) return payload;
  if (revision.length !== movimientos.length
    || revision.some((r, i) => r.movimiento.hash_dedupe !== movimientos[i].hash_dedupe)) {
    throw new Error("La revisión no corresponde al archivo. Revisa los movimientos de nuevo antes de confirmar.");
  }
  return payload.map((p, i) => ({ ...p, espejo_revisado_id: revision[i].espejo?.id ?? null,
    espejo_revisado_huella: revision[i].espejo ? huellaEspejoImportacion(revision[i].espejo!) : null }));
}

async function confirmarEspejos(cuentaBancariaId: string, filas: ReturnType<typeof filasParaAbsorcion>) {
  // El mismo RPC incorpora la fila bancaria a un cobro interno único y
  // devuelve los egresos conciliados que deben omitirse sin tocar su cargo.
  const { data, error } = await supabase.rpc("absorber_espejos_importacion", {
    p_cuenta_bancaria_id: cuentaBancariaId,
    p_filas: toDbJson(filas),
  });
  if (error) throw error;
  const resultado = data && typeof data === "object" && !Array.isArray(data) ? data : null;
  const vinculados = typeof resultado?.absorbidos === "number" ? resultado.absorbidos : 0;
  const omitidos = Array.isArray(resultado?.egresos_duplicados) ? resultado.egresos_duplicados : [];
  return { vinculados, vistos: new Set(omitidos.filter((hash): hash is string => typeof hash === "string")) };
}

export async function importarMovimientos(
  cuentaBancariaId: string,
  movimientos: MovimientoParseado[],
  userId: string | null,
  revision?: FilaRevisionImportacion[],
): Promise<ImportarResultado> {
  if (movimientos.length === 0) return { total: 0, nuevos: 0, duplicados: 0 };
  if (revision?.some((fila) => fila.estado === "Importe distinto")) {
    throw new Error("El importe del archivo difiere de un movimiento existente. Resuelve la diferencia antes de importar.");
  }
  const payload: TablesInsert<"bbva_movimientos">[] = movimientos.map((m) => ({
    cuenta_bancaria_id: cuentaBancariaId,
    fecha: m.fecha,
    concepto: m.concepto,
    referencia: m.referencia,
    cargo: m.cargo,
    abono: m.abono,
    saldo: m.saldo,
    hash_dedupe: m.hash_dedupe,
    importado_por: userId,
  }));
  const vistos = await leerDuplicadosImportacion(cuentaBancariaId, movimientos);
  const filasRevisadas = filasParaAbsorcion(payload, movimientos, revision)
    .filter((fila) => !vistos.has(fila.hash_dedupe));
  const resultado = filasRevisadas.length ? await confirmarEspejos(cuentaBancariaId, filasRevisadas)
    : { vinculados: 0, vistos: new Set<string>() };
  const vinculados = resultado.vinculados;
  for (const hash of resultado.vistos) vistos.add(hash);
  // La absorción cambia el hash del espejo. Se releen las huellas restantes
  // antes del insert para contar correctamente los espejos y las carreras.
  if (vinculados) {
    const confirmados = await leerDuplicadosImportacion(cuentaBancariaId, movimientos);
    for (const hash of confirmados) vistos.add(hash);
  }
  if (revision?.some((r) => r.espejo && esEgresoConciliado(r.espejo) && !vistos.has(r.movimiento.hash_dedupe))) {
    throw new Error("LC_IMPORTACION_REVISION_CAMBIO: no se pudo comprobar el egreso conciliado");
  }
  const nuevosPayload = payload.filter((p) => {
    const hash = p.hash_dedupe as string;
    if (vistos.has(hash)) return false;
    vistos.add(hash);
    return true;
  });
  // Duplicados REALES: los que ya existían vivos en la cuenta.
  const duplicadosExistentes = Math.max(0, payload.length - nuevosPayload.length - vinculados);
  let nuevos = 0;
  for (const trozo of trocear(nuevosPayload)) {
    const { data, error } = await supabase
      .from("bbva_movimientos")
      .insert(trozo)
      .select("id");
    if (error) {
      // MNY: éxito parcial explícito. Se deja constancia en bitácora de lo que
      // sí quedó guardado antes de propagar el error con los conteos.
      const faltantes = nuevosPayload.length - nuevos;
      await bitacoraImportarMovimientos(
        cuentaBancariaId, movimientos.length, nuevos, duplicadosExistentes, { faltantes, vinculados },
      );
      throw new ImportacionParcialError(nuevos, faltantes, error, vinculados);
    }
    nuevos += (data ?? []).length;
  }

  await bitacoraImportarMovimientos(
    cuentaBancariaId, movimientos.length, nuevos, duplicadosExistentes, { faltantes: 0, vinculados },
  );
  return { total: movimientos.length, nuevos, duplicados: duplicadosExistentes, ...(vinculados > 0 ? { vinculados } : {}) };
}
