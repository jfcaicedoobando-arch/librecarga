import { z } from "zod";
import { DEFAULT_EMBARQUE_VALUES } from "../../domain/mappers/embarqueFromDb";
import { esRegistro } from "@/lib/domain/registros";

const texto = z.string();
const n = z.number().finite();
const contenedor = z.object({
  id: texto.optional(), numero_contenedor: texto, tipo_contenedor: texto, bl_house: texto,
  peso_kg: n, volumen_m3: n, piezas: n, orden: n,
});

const formulario = z.object({
  modo: texto, tipo: texto, clienteId: texto, shipper: texto, shipperManual: texto, consignatario: texto,
  consignatarioManual: texto, incoterm: texto, descripcionMercancia: texto, pesoKg: texto,
  volumenM3: texto, piezas: texto, tipoCarga: texto, msdsArchivo: texto.nullable(),
  subiendoMsds: z.boolean(), puertoOrigen: texto, puertoDestino: texto, puertoOrigenId: texto.nullable(),
  puertoDestinoId: texto.nullable(), naviera: texto, navieraId: texto.nullable(), tipoServicio: texto,
  contenedor: texto, tipoContenedor: texto, contenedores: contenedor.array(), agente: texto,
  agenteId: texto.nullable(), blMaster: texto, blHouse: texto, aeropuertoOrigen: texto,
  aeropuertoDestino: texto, aerolinea: texto, mawb: texto, hawb: texto, ciudadOrigen: texto,
  ciudadDestino: texto, transportista: texto, cartaPorte: texto, etd: texto, eta: texto,
  tipoCambioUSD: texto, tipoCambioEUR: texto, tarifaId: texto, cartaGarantia: z.boolean(),
  diasLibresDestino: texto, diasAlmacenaje: texto, seguro: z.boolean(), valorSeguroUsd: texto,
  notas: texto, agenteAduanalId: texto.nullable(), buque: texto, viaje: texto,
});

const concepto = z.object({
  id: n, dbId: texto.nullish(), concepto: texto, moneda: texto, contenedorId: texto.nullish(),
});
const venta = concepto.extend({
  cantidad: n, precioUnitario: n, evaluacionFiscal: z.json().optional(),
  tasaRetIsr: n.nullish(), montoRetIsr: n.nullish(), tasaRetIva: n.nullish(),
  origen: texto.nullish(), cotizacionConceptoOrigenId: texto.nullish(),
  aplicaIva: z.boolean().nullish(), tasaIva: n.nullish(), tipoIva: texto.nullish(),
  estadoFacturacion: texto.nullish(),
});
const costo = concepto.extend({
  proveedorId: texto, proveedorNombre: texto.nullish(), monto: n, estadoLiquidacion: texto.nullish(),
});

// Se restauran todos los renglones o ninguno. Perder un costo alteraría el margen.
export const borradorEmbarque = z.object({
  version: z.literal(1), savedAt: n,
  values: z.preprocess((v) => esRegistro(v) ? { ...DEFAULT_EMBARQUE_VALUES, ...v } : v, formulario),
  currentStep: n.int().positive().catch(1),
  conceptosVenta: venta.array().default([]), conceptosCosto: costo.array().default([]),
  cotizacionVinculadaId: texto.nullable().catch(null), tabId: texto.optional().catch(undefined),
});
