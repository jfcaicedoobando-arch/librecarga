import { z } from "npm:zod@4.6.7";
import type { Lector } from "./lecturas.ts";
import { cantidad, codigo, cursor, fecha, folio, paginacion } from "./paginas.ts";

const estado = z.enum(["Confirmado","En Tránsito","En Proceso","Arribo","En Aduana","Entregado","EIR","Por liquidar"]);
const estadoRespuesta = z.enum([...estado.options, "Cerrado"]);
const maximoLote = 50;
// El descriptor MCP admite mayúsculas y minúsculas también para el UUID máximo.
const uuidLote = z.string()
  .regex(/^(?:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|[fF]{8}-[fF]{4}-[fF]{4}-[fF]{4}-[fF]{12})$/)
  .toLowerCase().meta({ format: "uuid" });
const lote = z.array(uuidLote).min(1).max(maximoLote)
  .transform(ids => [...new Set(ids)])
  .describe("De 1 a 50 UUID de embarques. Omite embarque y cursor. Incluye los cerrados que puedas consultar.");
const respuesta = z.object({
  ...paginacion,
  resumen:z.object({ expedientes:cantidad, alertas:cantidad, activos:cantidad }),
  noDisponibles:z.array(z.uuid()).max(maximoLote).optional(),
  filas:z.array(z.object({
    id:z.uuid(), expediente:folio, estado:estadoRespuesta, responsable:z.uuid().nullable(), eta:fecha.nullable(),
    diasSinSeguimiento:z.int().nullable(),
    motivos:z.array(z.enum(["prearribo","sin_seguimiento","documentos","demoras","cierre","reapertura","revisar_reapertura"])),
    faltantes:cantidad, documentos:z.array(z.uuid()), demorasPendientes:cantidad, bloqueos:z.array(codigo).nullable(),
    fechasContenedor:z.array(z.object({
      id:z.uuid(), faltaDescarga:z.boolean(), faltaDevolucion:z.boolean(),
    })).optional(),
  })),
});

export const alertas: Lector = {
  name:"lc_alertas_embarques",
  description:"Alertas de embarques activos, incluidos los reabiertos. Usa embarques para consultar hasta 50 UUID en una operación, incluidos los cerrados visibles. noDisponibles indica los UUID fuera del resultado. El detalle identifica documentos y fechas faltantes por contenedor. Una fecha faltante no demuestra demora. El cierre se evalúa en Entregado, EIR y Por liquidar.",
  schema:z.strictObject({
    estado:estado.optional(), responsable:z.uuid().optional(), embarque:z.uuid().optional(),
    embarques:lote.optional(),
    horizonteDias:cantidad.max(365).optional().describe("Arribos desde hoy hasta el día indicado, inclusive."),
    soloAlertas:z.boolean().optional()
      .describe("Predeterminado verdadero para el listado general. Las selecciones por UUID incluyen expedientes sin alertas."),
    sinResponsableActivo:z.literal(true).optional()
      .describe("Solo para quien ve el equipo. Lista expedientes sin responsable activo identificado. Omite responsable."),
    soloSinBloqueosCierre:z.literal(true).optional()
      .describe("Incluye los evaluados sin bloqueos técnicos aunque no tengan alertas. Revisa las observaciones antes de cerrar."),
    cursor:cursor.optional(),
  }).refine(p=>!(p.sinResponsableActivo && p.responsable))
    .refine(p=>!p.embarques || (!p.embarque && !p.cursor)),
  salida(r,base) {
    const x = respuesta.parse(r);
    return { ...x,filas:x.filas.map(f=>{
      const url = new URL("/embarques/"+f.id,base);
      if (f.faltantes) url.searchParams.set("tab","documentos");
      return { ...f,url:url.href };
    }) };
  },
};
