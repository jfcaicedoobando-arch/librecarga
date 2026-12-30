import { z } from "npm:zod@4.6.7";

export const fecha = z.iso.date();
export const mes = z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/);
export const moneda = z.string().regex(/^[A-Z]{3}$/);
export const importe = z.string().regex(/^-?\d+(\.\d+)?$/);
export const cantidad = z.int().nonnegative();
export const cursor = z.string().regex(/^[0-9a-f]{64}:[1-9][0-9]{0,7}$/)
  .describe("Copia siguienteCursor con los mismos filtros. Si cambia el corte, descarta todas las páginas y empieza sin cursor.");
export const paginacion = { corte: fecha, zonaHoraria: z.literal("America/Mexico_City"), total: cantidad, siguienteCursor: cursor.nullable() };
export const intervalo = { inicio: fecha, fin: fecha, cursor: cursor.optional() };
export const codigo = z.string().regex(/^[a-z_]{1,60}$/);
export const folio = z.string().nullish().transform(x =>
  x && /^[\p{Letter}\d_./#-]{1,64}$/u.test(x) && !x.includes("//") ? x : null);

export function linkCobro(base: string, factura: string, pago: string) {
  const link = new URL("/facturacion/" + factura, base);
  link.searchParams.set("tab", "cobros");
  link.hash = "cobro-" + pago;
  return link;
}

export function linkBanco(base: string, cuenta: string, periodo: string, linea?: string) {
  const link = new URL("/tesoreria/conciliacion", base);
  link.searchParams.set("cuenta", cuenta);
  link.searchParams.set("mes", periodo.slice(0, 7));
  if (linea) link.searchParams.set("linea", linea);
  return link;
}
