import { z } from "zod";

export const naturalezas = [
  "Por identificar",
  "Cobro",
  "Costo",
  "Gasto",
  "Anticipo",
  "Activo",
  "Préstamo",
  "Capital",
  "Traspaso",
  "Terceros",
  "Reintegro",
  "Impuesto",
  "Otro",
];
export const soportes = [
  "Por revisar",
  "CFDI",
  "Invoice extranjera",
  "Nota relacionada",
  "Contrato",
  "Orden bancaria",
  "Acta",
  "Pedimento",
  "Otro",
];
const base = z.object({
  id: z.string(),
  fecha: z.string(),
  concepto: z.string(),
  referencia: z.string(),
  importe: z.number(),
});
export const bandeja = z.object({
  moneda: z.string(),
  cierre: z.string().nullable(),
  movimientos: z.array(base.extend({ aplicado: z.number(), version: z.string() })),
  filas: z.array(
    base.extend({
      archivo: z.string(),
      ocurrencia: z.number(),
      saldo: z.number().nullable(),
      revision: z
        .object({ naturaleza: z.string(), soporte: z.string(), aclaracion: z.boolean(), detalle: z.string() })
        .nullable(),
      vinculos: z.array(
        z.object({ id: z.string(), movimiento: z.string(), importe: z.number(), motivo: z.string() }),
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
const exacta = (x: Linea | Apunte) => JSON.stringify([x.fecha, x.importe, x.referencia.trim().toLowerCase()]);
export function propuestas(d: Bandeja) {
  const grupos = new Map<string, Apunte[]>(),
    frecuencia = new Map<string, number>();
  for (const m of d.movimientos) {
    const k = exacta(m);
    grupos.set(k, [...(grupos.get(k) ?? []), m]);
  }
  for (const l of d.filas) frecuencia.set(exacta(l), (frecuencia.get(exacta(l)) ?? 0) + 1);
  return d.filas.map((linea) => {
    const k = exacta(linea),
      op = grupos.get(k) ?? [],
      pendiente = resto(linea);
    const unica =
      op.length === 1 &&
      frecuencia.get(k) === 1 &&
      !!linea.referencia.trim() &&
      op[0].aplicado === 0 &&
      !linea.vinculos.length &&
      !linea.revision?.aclaracion &&
      (!d.cierre || linea.fecha > d.cierre);
    const estado = !pendiente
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
  return { linea: l.id, movimiento: m.id, version: m.version, importe, motivo };
}
