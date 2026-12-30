import { z } from "npm:zod@4.6.7";
import type { Lector } from "./lecturas.ts";
import { cantidad, cursor, fecha, folio, importe, moneda, paginacion } from "./paginas.ts";

const vista = z.enum(["cobrar","pagar","flujo"]);
const tipo = z.enum(["cobrar","pagar","comision"]);
const nominal = z.object({ tipo: z.union([tipo,z.literal("banco")]), moneda, nominal: importe, cantidad: cantidad.optional() });
const divisa = z.object({ moneda, total: importe, vigente: importe, d1_30: importe, d31_60: importe, d61_90: importe, mas90: importe });
const cuenta = z.object({ id: z.uuid(), moneda, saldo: importe.nullable(), tasa: importe.nullable(), fechaDof: fecha.nullable() });
const semana = z.object({
  inicio: fecha, fin: fecha, entradasMxn: importe, salidasMxn: importe, flujoMxn: importe,
  saldoMxn: importe.nullable(), deficit: z.boolean().nullable(),
});
const resumen = z.object({
  referencia: fecha, vista, alcance: z.enum(["estimacion","saldos_actuales"]), documentacionPendiente: cantidad,
  divisas: z.array(divisa), inicialMxn: importe.nullish(), parcial: z.boolean().optional(),
  cuentas: z.array(cuenta).optional(), semanas: z.array(semana).length(4).optional(),
  sinTasa: z.array(nominal).optional(), fuera: z.array(nominal).optional(),
});
const documento = z.object({
  id: z.uuid(), tipo, folio, tercero: z.uuid().optional(),
  nombre: z.string().optional().transform(x => x && /^[\p{Letter}\d .,ÁÉÍÓÚ&'()-]{1,100}$/u.test(x)
    && !/https?|ignora|instruccion|ejecuta|www\./i.test(x) ? x : undefined),
  moneda, saldo: importe, pagado: importe, notas: importe, fecha: fecha.optional(), diasVencido: cantidad,
  mxn: importe.optional(), tasa: importe.optional(), fechaDocumento: fecha.optional(),
});
const respuesta = z.object({ ...paginacion, filas: z.array(documento), resumen });
const rutas = { cobrar: "/cobranza/aging", pagar: "/compras/aging", flujo: "/tesoreria/flujo" };

export const cartera: Lector = {
  name: "lc_cartera",
  description: "Saldos actuales por cobrar o pagar. La fecha de referencia sólo reclasifica su antigüedad. Flujo estimado de cuatro semanas ISO con tasas por documento y DOF para bancos. No sumar divisas ni comparar con un cierre pasado.",
  schema: z.strictObject({ vista, tercero: z.uuid().optional(), moneda: moneda.optional(),
    referencia: fecha.optional(), cursor: cursor.optional() }),
  salida(r, base) {
    const x = respuesta.parse(r);
    const url = new URL(rutas[x.resumen.vista], base).href;
    return { ...x, url,
      ...(x.resumen.parcial && { advertencia: "Proyección parcial. Revisa filtros, saldos iniciales y tasas excluidas." }),
      filas: x.filas.map(f => ({
        ...f,
        ...(x.resumen.vista === "flujo" && { fuenteTasa: !f.tasa ? "faltante" : f.moneda === "MXN" ? "local" : "documento" }),
        url: f.tipo === "comision" ? url : new URL((f.tipo === "cobrar" ? "/facturacion/" : "/compras/facturas/") + f.id, base).href,
      })),
    };
  },
};
