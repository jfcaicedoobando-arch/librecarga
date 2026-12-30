import { z } from "npm:zod@4.6.7";
import type { Lector } from "./lecturas.ts";
import { cantidad, codigo, cursor, fecha, folio, importe, moneda, paginacion } from "./paginas.ts";

const pesos = importe.nullable();
const concepto = z.string().transform(x=>
  /^[\p{L}\p{N} ().,_/-]{1,100}$/u.test(x) && !x.includes("//") ? x : null);
const columna = z.object({
  concepto, moneda, cotizado:pesos, ajustado:pesos, presupuesto:pesos, ajusteSellado:z.boolean(),
  facturado:pesos, facturas:z.array(z.uuid()), cambioTarifa:pesos, cambioCompra:pesos, cambioOperativo:pesos,
});
const fila = z.object({
  id:z.uuid(), expediente:folio, fecha, cotizacion:z.uuid().nullable(), versionAceptada:cantidad.nullable(),
  ventaMxn:pesos, costoMxn:pesos, utilidadMxn:pesos, margenPct:pesos, minimoPct:importe,
  debajoDelMinimo:z.boolean().nullable(), efectoVentaMxn:pesos, efectoCostoMxn:pesos, efectoCambioComprasMxn:pesos,
  completa:z.boolean(), conceptosSinSoporte:cantidad, ventasDocumentadas:cantidad, segurosVinculados:cantidad,
  creditosVenta:cantidad, motivos:z.array(codigo), columnas:z.array(columna),
});
const reporte = z.object({ ...paginacion, resumen:z.object({completos:cantidad,incompletos:cantidad}), filas:z.array(fila) });

export const margen: Lector = {
  name:"lc_margen_embarque",
  description:"Utilidad documentada del ERP en MXN por embarque o fechas de creación. Columnas por concepto y divisa antes de notas de proveedor. El efecto cambiario es parte de la variación de compras. Nulos indican datos no verificables.",
  schema:z.strictObject({
    embarque:z.uuid().optional(), inicio:fecha.optional(), fin:fecha.optional(), cursor:cursor.optional(),
  }).refine(p=>p.embarque ? !p.inicio && !p.fin : !!p.inicio && !!p.fin),
  salida(r,base) {
    const x = reporte.parse(r);
    return { ...x, filas:x.filas.map(f=>({ ...f, url:new URL("/embarques/"+f.id+"?tab=pnl",base).href })) };
  },
};
