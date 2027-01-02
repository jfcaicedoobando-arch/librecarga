import { z } from "npm:zod@4.6.7";
import { escalares } from "./campos.ts";
import { reintegroConciliado, usoApunte } from "./repEnBanco.ts";

const avisos = {
  listo: null,
  sustitucion_pendiente: "Espera el cierre de la sustitución antes de usar la tasa del nuevo REP.",
  falta_soporte: "Falta acreditar el tipo de cambio. Revisa el comprobante del cobro y el REP vigente.",
  discrepancia: "El cobro y el REP tienen tasas distintas. Revisa ambos respaldos con Contabilidad.",
};

// El motor SQL determina las tasas. El MCP sólo publica la evidencia autorizada
// y funciona también con versiones del servidor sin esta proyección.
export const paridadPuente = z.object({
  fechaPago: z.iso.date(),
  moneda: z.enum(["USD", "EUR"]),
  tcCobro: z.number().nullable(),
  tcRep: z.number().nullable(),
  origenCobro: z.enum(["pago", "rep_sustituto", "sin_soporte"]),
  origenRep: z.enum(["pago", "rep_sustituto", "sin_soporte", "sin_rep"]),
  estado: z.enum(["listo", "sustitucion_pendiente", "falta_soporte", "discrepancia"]),
  discrepancia: z.boolean(),
}).transform(p => ({ ...p, aviso: avisos[p.estado] })).nullish().catch(null);

const documentos = z.array(z.looseObject({ paridadPuente })).optional();
export const facturas = z.looseObject({ documentos });
export const detalle = z.looseObject({
  renglones: z.array(z.looseObject({
    reintegroConciliado, historial: z.array(facturas.extend(usoApunte)).optional(),
  })).optional(),
});

const tasas = z.object({
  tcPreparado: z.number().nullish().catch(null),
  tcVigente: z.number().nullish().catch(null),
  discrepanciaTc: z.boolean().nullish().catch(null),
  fechaPagoPreparada: z.iso.date().nullish().catch(null),
  fechaPago: z.iso.date().nullish().catch(null),
  origenConAviso: z.boolean().optional().catch(undefined),
  paridadPuente,
});

export function envios(data: Record<string, unknown>) {
  return {
    ...escalares(data, ["estado", "suspendido", "contacto", "corteDatos", "revisados", "siguienteOffset"]),
    eventos: Array.isArray(data.eventos) ? data.eventos.map(e => ({
      ...escalares(e, [
        "evento", "version", "tipo", "fecha", "fechaPreparada", "moneda", "importe", "cola", "intentos",
        "polizaAcusada", "origen", "uuid", "uuidRelacionado", "uuidPreparado", "uuidRelacionadoPreparado",
        "categoria", "validacionPrevista",
      ]),
      ...tasas.parse(e),
    })) : [],
  };
}
