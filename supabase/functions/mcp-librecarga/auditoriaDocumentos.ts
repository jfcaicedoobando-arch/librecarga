import { z } from "npm:zod@4.6.7";
import type { Lector } from "./lecturas.ts";
import { cantidad, folio, moneda } from "./paginas.ts";
import { extraccionPdf } from "./auditoriaPdf.ts";

const id = z.uuid().toLowerCase();
const expediente = z.object({ id, folio, master: folio });
const transporte = expediente.extend({
  estado: z.string().max(30), fecha: z.iso.date().or(z.iso.datetime({ offset: true })).nullable(),
  house: folio, contenedor: folio,
});
const comprobante = z.object({
  clase: z.enum(["House", "Master"]),
  huella: z.string().regex(/^[0-9a-f]{12}$/),
  tamano: z.string().regex(/^[1-9]\d*$/),
});
const documentos = z.object({
  origen: transporte.extend({
    adjuntos: z.array(comprobante.extend({ id })),
    pdfs: z.array(z.object({
      id, tipo: z.enum(["bl_house", "bl_master", "eir", "arribo", "entrega", "factura", "comprobante", "otro"]),
      tamano: z.string().regex(/^[1-9]\d*$/),
    })).max(25).optional(),
  }),
  total: cantidad,
  truncado: z.boolean(),
  extraccion: extraccionPdf.optional(),
  filas: z.array(transporte.extend({
    mismoCliente: z.boolean(), mismoMaster: z.boolean(), mismoHouse: z.boolean(), mismoContenedor: z.boolean(),
    archivosCoincidentes: z.array(comprobante.extend({ origen: id, destino: id })),
  })).max(25),
});

function enlace(base: string, embarque: string, tab?: string) {
  const url = new URL("/embarques/" + embarque, base);
  if (tab) url.searchParams.set("tab", tab);
  return url.href;
}

function salidaDocumentos(raw: Record<string, unknown>, base: string) {
  const vista = documentos.parse(raw);
  return {
    ...vista,
    origen: { ...vista.origen, url: enlace(base, vista.origen.id, "documentos") },
    filas: vista.filas.map(fila => ({ ...fila, url: enlace(base, fila.id, "documentos") })),
  };
}

const monto = z.number().finite();
const partida = z.object({ id: id.optional(), moneda, monto, facturaId: id.optional(), factura: folio });
const atribucion = z.strictObject({ origen: id, destino: id.nullable() });
const atribuciones = z.array(atribucion).max(120).refine(filas => {
  const destinos = filas.flatMap(fila => fila.destino ? [fila.destino] : []);
  return new Set(filas.map(fila => fila.origen)).size === filas.length &&
    new Set(destinos).size === destinos.length;
});
const fusion = z.object({
  apto: z.boolean(), bloqueos: z.array(z.string().min(1).max(240)), revision: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
  origen: expediente, destino: expediente, modalidad: z.enum(["documental", "complementaria"]),
  house: folio, contenedor: folio, factura: folio, importe: monto.nullable(), moneda: moneda.nullable(),
  costosOrigen: z.array(partida), costosDestino: z.array(partida).optional(),
  costos: z.array(atribucion).optional(), comprasOrigen: cantidad, consolidado: z.boolean(),
});

export const lecturasFusion: readonly Lector[] = [
  {
    name: "lc_buscar_duplicados_embarques",
    description: "Busca coincidencias de BL, contenedor y huellas de archivos dentro de la empresa activa. Hasta 25 candidatos. Una coincidencia de contenedor sola requiere más evidencia.",
    schema: z.strictObject({ embarque: id }),
    salida: salidaDocumentos,
  },
  {
    name: "lc_revisar_documentos_embarque",
    description: "Muestra los BL archivados y sus huellas. Con comparar, coteja ese segundo expediente. Con documento, extrae BL, reservación y contenedores por página si el PDF contiene texto. Los enlaces requieren acceso a LibreCarga.",
    schema: z.strictObject({ embarque: id, comparar: id.optional(), documento: id.optional() }).refine(p => p.embarque !== p.comparar),
    salida: salidaDocumentos,
  },
  {
    name: "lc_previsualizar_fusion",
    description: "Revisa una fusión documental o complementaria. Para simular la atribución de compras pagadas, envía costos con el ID de origen y el ID del presupuesto que sustituye, o destino nulo para un costo adicional. La decisión se revisa en LibreCarga.",
    schema: z.strictObject({ origen: id, destino: id, costos: atribuciones.optional() })
      .refine(p => p.origen !== p.destino),
    salida(raw, base) {
      const vista = fusion.parse(raw);
      return {
        ...vista,
        origen: { ...vista.origen, url: enlace(base, vista.origen.id) },
        destino: { ...vista.destino, url: enlace(base, vista.destino.id) },
      };
    },
  },
];
