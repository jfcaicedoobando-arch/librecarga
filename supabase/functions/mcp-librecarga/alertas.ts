import { z } from "npm:zod@4.6.7";
import type { Lector } from "./lecturas.ts";
import { cantidad, codigo, cursor, fecha, folio, paginacion } from "./paginas.ts";

const estado = z.enum(["Confirmado","En Tránsito","En Proceso","Arribo","En Aduana","Entregado","EIR","Por liquidar"]);
const respuesta = z.object({
  ...paginacion,
  resumen:z.object({ expedientes:cantidad, alertas:cantidad, activos:cantidad }),
  filas:z.array(z.object({
    id:z.uuid(), expediente:folio, estado, responsable:z.uuid().nullable(), eta:fecha.nullable(),
    diasSinSeguimiento:z.int().nullable(), motivos:z.array(z.enum(["prearribo","sin_seguimiento","documentos","demoras","cierre"])),
    faltantes:cantidad, documentos:z.array(z.uuid()), demorasPendientes:cantidad, bloqueos:z.array(codigo).nullable(),
  })),
});

export const alertas: Lector = {
  name:"lc_alertas_embarques",
  description:"Alertas de embarques activos por prearribo, seguimiento, documentos, demoras y cierre. El detalle por embarque incluye IDs de documentos pendientes. El cierre se evalúa en Entregado, EIR y Por liquidar.",
  schema:z.strictObject({
    estado:estado.optional(), responsable:z.uuid().optional(), embarque:z.uuid().optional(),
    horizonteDias:cantidad.max(365).optional().describe("Arribos desde hoy hasta el día indicado, inclusive."),
    soloAlertas:z.boolean().optional().describe("Predeterminado verdadero. Usa falso para listar todos los expedientes activos."),
    cursor:cursor.optional(),
  }),
  salida(r,base) {
    const x = respuesta.parse(r);
    return { ...x,filas:x.filas.map(f=>{
      const url = new URL("/embarques/"+f.id,base);
      if (f.faltantes) url.searchParams.set("tab","documentos");
      return { ...f,url:url.href };
    }) };
  },
};
