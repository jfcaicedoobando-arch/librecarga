import { z } from "npm:zod@4.6.7";
import type { Lector } from "./lecturas.ts";
import { cantidad, cursor, folio, paginacion } from "./paginas.ts";

const vista = z.enum(["sin_respuesta","pricing"]);
const segmento = z.enum(["clientes","prospectos"]);
const comun = {
  id:z.uuid(), folio, oportunidad:z.uuid().nullable(), responsable:z.uuid().nullable(),
  desde:z.iso.datetime({offset:true}), dias:cantidad,
};
const respuesta = z.object({
  ...paginacion,
  resumen:z.object({vista,diasMinimos:cantidad}),
  filas:z.array(z.union([
    z.object({...comun, estado:z.literal("enviada"), kam:z.uuid().nullable(), segmento, origen:z.enum(["creacion","envio"])}),
    z.object({...comun, estado:z.enum(["por_cotizar","cotizada"]), asignada:z.uuid().nullable(),
      version:cantidad, cotizacion:z.uuid().nullable()}),
  ])),
});

export const comercial: Lector = {
  name:"lc_seguimiento_comercial",
  description:"Cotizaciones enviadas sin respuesta (5 días por defecto, por creador y segmento) o Pricing respondido por cotizar (0 días, por solicitante). El ejecutivo de Pricing sólo ve sus asignaciones. Indica el ID de solicitud para verificar su versión aunque ya esté cotizada.",
  schema:z.strictObject({
    vista, diasMinimos:cantidad.max(3650).optional(), segmento:segmento.optional(),
    mios:z.boolean().optional(), responsable:z.uuid().optional(), solicitud:z.uuid().optional(), cursor:cursor.optional(),
  }).refine(p=>p.vista==="pricing" ? !p.segmento : !p.solicitud),
  salida(r,base) {
    const x = respuesta.parse(r);
    return { ...x, filas:x.filas.map(f=>({ ...f, url:new URL(f.estado==="enviada"
      ? "/cotizaciones/"+f.id : "/costeo/tarifas?tab=bandeja&id="+f.id,base).href })) };
  },
};
