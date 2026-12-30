import { z } from "npm:zod@4.6.7";
import type { Lector } from "./lecturas.ts";
import { cantidad, fecha, folio, importe, intervalo, linkCobro, moneda, paginacion } from "./paginas.ts";

const id = z.uuid();
const tipo = z.enum(["rep_pendiente", "rep_error", "borrador", "venta"]);
const comun = { id, fecha, folio };
const respuesta = z.object({
  ...paginacion,
  resumen: z.object({ hoy: fecha, limiteEta: fecha, topeVisualBorradores: cantidad,
    borradores: cantidad, ventas: cantidad, repPendientes: cantidad, repErrores: cantidad }),
  filas: z.array(z.discriminatedUnion("tipo", [
    z.object({ ...comun, tipo: z.enum(["rep_pendiente","rep_error"]), importe, moneda, factura: id, conciliado: z.boolean() }),
    z.object({ ...comun, tipo: z.literal("borrador"), importe, moneda }),
    z.object({ ...comun, tipo: z.literal("venta"), conceptos: z.array(z.object({
      moneda, pendiente: importe, cubierto: importe, sinTasa: z.boolean(), ids: z.array(id),
    })) }),
  ])),
});

export const facturacion: Lector = {
  name: "lc_pendientes_facturacion",
  description: "Bandejas de hasta 366 días. REP por fecha de cobro, borradores por emisión y ventas por ETA hasta hoy + 3 días de Ciudad de México. Conserva importes por divisa. Usa el cobro existente para revisar su REP.",
  schema: z.strictObject({ ...intervalo, tipo: tipo.optional(), cliente: id.optional() }),
  salida(r, base) {
    const x = respuesta.parse(r);
    return {
      ...x,
      ...(x.resumen.borradores > x.resumen.topeVisualBorradores && {
        advertencia: "La bandeja visual muestra hasta 500 borradores. Recorre todas las páginas.",
      }),
      filas: x.filas.map(f => {
        if (f.tipo === "venta") return { ...f, url: new URL("/embarques/" + f.id, base).href };
        if (f.tipo === "borrador") return { ...f, url: new URL("/facturacion/" + f.id, base).href };
        return { ...f, url: linkCobro(base, f.factura, f.id).href, paso: "Revisar el REP del cobro ya registrado." };
      }),
    };
  },
};
