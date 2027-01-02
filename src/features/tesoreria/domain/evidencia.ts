import { z } from "zod";

export const naturalezas = [
  "Por identificar", "Cobro", "Costo", "Gasto", "Comisión bancaria", "IVA bancario", "Anticipo",
  "Activo", "Préstamo", "Capital", "Traspaso", "Terceros", "Reintegro", "Impuesto", "Otro",
];
export const soportes = [
  "Por revisar", "CFDI", "Invoice extranjera", "Nota relacionada", "Contrato",
  "Orden bancaria", "Acta", "Pedimento", "Otro",
];
const base = z.object({
  id: z.string(),
  fecha: z.string(),
  concepto: z.string(),
  referencia: z.string(),
  importe: z.number(),
});
export const contrapartes = z.array(
  base.extend({
    cuenta: z.string(),
    moneda: z.string(),
    versionLinea: z.string(),
  }),
);
export type AccionBanco = "confirmar" | "clasificar" | "revertir" | "traspasar" | "separar";
const registro = z.object({
  id: z.string(),
  movimiento: z.string(),
  importe: z.number(),
  motivo: z.string(),
  fecha: z.string().nullable(),
  baja: z.string().nullish(),
  referencia: z.string().nullable(),
  autor: z.string(),
  creado: z.string(),
  reverso: z.string().nullable(),
  cobros: z.array(
    z.object({
      fechaPago: z.string(),
      estadoRep: z.string(),
      timbrado: z.string().nullable(),
    }),
  ),
});
export const bandeja = z.object({
  moneda: z.string(),
  cierre: z.string().nullable(),
  corte: z.string().nullish(),
  inicioIntercambio: z.string().nullish(),
  aperturas: z
    .array(
      z.object({
        desde: z.string(),
        banco: z.number(),
        auxiliar: z.number().nullable(),
        compararDesde: z.string().optional(),
        aperturaPdf: z.number().optional(),
        alCorte: z.number().optional(),
      }),
    )
    .optional(),
  fechasLotePendiente: z.array(z.string()).optional(),
  movimientos: z.array(
    base.extend({
      aplicado: z.number(), capturadoEn: z.string().nullish(),
      version: z.string(),
      versionSaldo: z.string().optional(),
      repeticiones: z.number().optional(),
      estadoConciliacion: z.enum(["Pendiente", "Ignorado", "Conciliado"]).nullish(),
      motivoIgnorar: z.string().nullish(), tipoRegistro: z.string().nullish(),
      repAgrupado: z.object({ estado: z.enum(["reservado", "emitido", "aplicado"]), folio: z.string().nullable() }).optional(),
      reintegroConciliado: z.boolean().optional(),
      elegible: z.boolean().optional(), motivoElegibilidad: z.string().nullish(),
      disponible: z.number().optional(), ajusteElegible: z.boolean().optional(),
      cobros: z.number().int().nonnegative().optional(),
    }),
  ),
  filas: z.array(
    base.extend({
      archivo: z.string(),
      statementId: z.guid().nullish(), version: z.number().int().positive().nullish(),
      ocurrencia: z.number(),
      saldo: z.number().nullable(),
      versionLinea: z.string().optional(),
      historial: z.array(registro).optional(),
      revision: z
        .object({
          naturaleza: z.string(),
          soporte: z.string(),
          aclaracion: z.boolean(),
          detalle: z.string(),
          historica: z.boolean().optional(),
          contraparte: z.string().nullish(),
          tipo_cambio: z.number().nullish(),
          otraCuenta: z.string().nullish(),
          otraFecha: z.string().nullish(),
          otraMoneda: z.string().nullish(),
          otroImporte: z.number().nullish(),
        })
        .nullable(),
      vinculos: z.array(
        z.object({ id: z.string(), movimiento: z.string(), importe: z.number(), motivo: z.string(),
          historicoERP: z.boolean().optional(), cobros: z.number().int().nonnegative().optional() }),
      ),
    }),
  ),
});
export type Bandeja = z.infer<typeof bandeja>;
export type Linea = Bandeja["filas"][number];
export type Apunte = Bandeja["movimientos"][number];
export const centavos = (n: number) => Math.round(Math.abs(n) * 100);
export const resto = (l: Linea) => centavos(l.importe) - l.vinculos.reduce((a, v) => a + centavos(v.importe), 0);
export const libre = (m: Apunte) => centavos(m.importe) - centavos(m.aplicado);
export const elegible = (m: Apunte) => !m.reintegroConciliado && m.elegible !== false && m.estadoConciliacion !== "Ignorado";
export const fechaHistorica = (d: Pick<Bandeja, "corte">, fecha: string) => !!d.corte && fecha < d.corte;
// La baja del apunte no revierte la aplicación. Conservar el importe reservado hasta
// la reversión humana. Un vínculo ya revertido sólo forma parte del historial.
export function bajaVinculada(linea: Linea) {
  if (!linea.historial?.length || !linea.vinculos.length) return null;
  const activos = new Set(linea.vinculos.map(v => v.id));
  return linea.historial.find(r => r.baja && activos.has(r.id))?.baja ?? null;
}
export const etiquetaEstado = (estado: string) => {
  if (estado === "Vinculada") return "Vinculado al banco";
  if (estado === "Propuesta") return "Con propuesta";
  return estado;
};
const exacta = (x: Linea | Apunte) => JSON.stringify([x.fecha, x.importe, x.referencia.trim().toLowerCase()]);
const individual = (m: Apunte) => elegible(m) && (m.cobros ?? 0) < 2 && m.tipoRegistro !== "lote_cobro";
function permiteExacta(linea: Linea, op: Apunte[], frecuencia: number | undefined, cierre: string | null) {
  return (
    op.length === 1 &&
    frecuencia === 1 &&
    !!linea.referencia.trim() &&
    op[0].aplicado === 0 &&
    individual(op[0]) &&
    (op[0].repeticiones ?? 1) === 1 &&
    !linea.revision?.historica &&
    !linea.vinculos.length &&
    !linea.revision?.aclaracion &&
    (!cierre || linea.fecha > cierre)
  );
}
export function propuestas(d: Bandeja) {
  const grupos = new Map<string, Apunte[]>(),
    frecuencia = new Map<string, number>();
  for (const m of d.movimientos) {
    if (fechaHistorica(d, m.fecha)) continue;
    const k = exacta(m);
    grupos.set(k, [...(grupos.get(k) ?? []), m]);
  }
  for (const l of d.filas) frecuencia.set(exacta(l), (frecuencia.get(exacta(l)) ?? 0) + 1);
  return d.filas.map((linea) => {
    const k = exacta(linea),
      op = grupos.get(k) ?? [],
      pendiente = resto(linea);
    if (bajaVinculada(linea)) return { linea, estado: "Revisar baja", pendiente, exacto: null };
    const historica = fechaHistorica(d, linea.fecha) || linea.revision?.historica;
    const unica = !historica && permiteExacta(linea, op, frecuencia.get(k), d.cierre);
    const estado = historica
      ? "Histórica"
      : !pendiente
        ? "Vinculada"
        : linea.revision?.aclaracion
          ? "Aclaración"
          : linea.vinculos.length
            ? "Parcial"
            : unica
              ? "Propuesta"
              : "Pendiente";
    return { linea, estado, pendiente, exacto: unica ? op[0] : null };
  });
}
export function partida(l: Linea, m: Apunte, importe: number, motivo: string) {
  return {
    linea: l.id,
    movimiento: m.id,
    version: m.version,
    importe,
    motivo,
    ...(l.versionLinea && { versionLinea: l.versionLinea }),
    ...(m.versionSaldo && { versionSaldo: m.versionSaldo }),
  };
}

export const clavePropuesta = (linea: Linea, apunte: Apunte) =>
  JSON.stringify([linea.id, linea.versionLinea, apunte.id, apunte.version, apunte.versionSaldo]);

const periodoCerrado = (datos: Bandeja, linea: Linea) => !!datos.cierre && linea.fecha <= datos.cierre;
export function estadoRevision(datos: Bandeja, linea: Linea, ocupado: boolean, historica: boolean) {
  const baja = bajaVinculada(linea);
  const cerrado = periodoCerrado(datos, linea);
  const completa = linea.vinculos.length > 0 && !resto(linea) && !baja;
  const previaAlInicio = fechaHistorica(datos, linea.fecha);
  const distribuible = !baja && !previaAlInicio && !completa;
  const apertura = previaAlInicio ? datos.corte : null;
  const requiereAclaracion = linea.revision?.aclaracion && distribuible && !historica && !cerrado;
  return { baja, cerrado, completa, apertura, distribuir: distribuible && !historica, requiereAclaracion, bloqueado: ocupado || cerrado };
}
