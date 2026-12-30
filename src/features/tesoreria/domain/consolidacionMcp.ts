import { z } from "zod";

const id = z.uuid();
const texto = z.string().regex(/\S/);
const monto = { importe: z.number(), moneda: texto };

export const consolidacionMcp = z.object({
  accion: z.literal("consolidacion_embarques"),
  empresa: texto, cuenta: id, banco: texto, ultimos: z.string(), fecha: z.iso.date(),
  linea: id, referencia: z.string(), motivo: texto, soporte: texto, naturaleza: texto,
  importe: z.number().positive(), moneda: z.literal("USD"), documento: texto, tercero: texto,
  forma: z.null(), metodo: z.null(), tipoCambio: z.number().positive(),
  saldo: z.number(), saldoFinal: z.number(), cartera: z.null(), carteraFinal: z.null(),
  origen: id, destino: id, facturaOrigen: id, facturaDestino: id, pagoOrigen: id, pagoDestino: id,
  movimiento: id, movimientoDuplicado: id, costoOrigen: id, costoDestino: id,
  houseOrigen: id, houseDestino: id.nullable(), houseReemplazo: z.boolean(),
  expedienteOrigen: texto, expedienteDestino: texto, folioOrigen: texto, folioDestino: texto,
  fechaDuplicado: z.iso.date(), house: texto, master: texto, contenedor: texto, folioProveedor: texto,
  revision: z.string().regex(/^[a-f0-9]{64}$/), importeCostoOrigen: z.number(), tipoCambioOrigen: z.number().positive(),
  apto: z.boolean(), bloqueos: z.array(texto),
  tipoCambioDestino: z.number().positive(), diferenciaCostoMxn: z.number(),
  costosRetirar: z.array(z.object({ id, concepto: texto, ...monto })),
  ventasRetirar: z.array(z.object({ id, concepto: texto, ...monto })),
  cotizacionOrigen: id.nullable(),
  ventasDestino: z.array(z.object({ folio: texto, ...monto })),
});

export type ConsolidacionMcp = z.infer<typeof consolidacionMcp>;

export function confirmarConsolidacion(r: ConsolidacionMcp) {
  const { origen, destino, pagoOrigen, pagoDestino, facturaOrigen, facturaDestino, revision } = r;
  return { origen, destino, pagoOrigen, pagoDestino, facturaOrigen, facturaDestino, revision };
}

export function coincideConsolidacion(r: ConsolidacionMcp, decision: ReturnType<typeof confirmarConsolidacion>) {
  const { origen, destino, pagoOrigen, pagoDestino, facturaOrigen, facturaDestino, revision } = decision;
  return r.origen === origen && r.destino === destino && r.pagoOrigen === pagoOrigen &&
    r.pagoDestino === pagoDestino && r.facturaOrigen === facturaOrigen &&
    r.facturaDestino === facturaDestino && r.revision === revision;
}

export function bloqueosConsolidacion(r: ConsolidacionMcp, pausada: boolean) {
  const bloqueos = [...new Set(r.bloqueos)];
  if (r.apto === false && !bloqueos.length) bloqueos.push("El servidor indica que la consolidación requiere revisión.");
  if (!pausada) bloqueos.push("La integración con LibrePaq debe estar en pausa para consolidar.");
  if (r.origen === r.destino || r.expedienteOrigen === r.expedienteDestino)
    bloqueos.push("Se necesitan dos expedientes distintos.");
  if (r.facturaOrigen === r.facturaDestino || r.folioOrigen === r.folioDestino || r.pagoOrigen === r.pagoDestino ||
      r.movimiento === r.movimientoDuplicado || r.fecha === r.fechaDuplicado)
    bloqueos.push("Las facturas, los pagos y los movimientos deben poder distinguirse.");
  if (r.costoOrigen === r.costoDestino || r.costosRetirar.some(c => c.id === r.costoDestino))
    bloqueos.push("El flete que se conserva aparece entre los costos por retirar.");
  if (r.ventasDestino.length === 0) bloqueos.push("Faltan las ventas del expediente que se conserva.");
  return bloqueos;
}

export const datosAcuseConsolidacion = z.object({
  accion: z.literal("consolidacion_embarques"), origen: id, destino: id,
  expedienteOrigen: texto, expedienteDestino: texto, factura: id, pago: id,
  movimiento: id, importe: z.number().positive(), moneda: z.literal("USD"),
  facturaCancelada: id, pagoRevertido: id, movimientoRevertido: id, costo: id,
  house: id, houseAnterior: id.nullable(), cotizacionOrigen: id.nullable(),
});

function destinoCorrecto(r: ConsolidacionMcp, a: z.infer<typeof datosAcuseConsolidacion>) {
  return a.facturaCancelada === r.facturaDestino && a.pagoRevertido === r.pagoDestino &&
    a.movimientoRevertido === r.movimientoDuplicado && a.costo === r.costoDestino &&
    a.house === r.houseOrigen && a.houseAnterior === r.houseDestino && a.cotizacionOrigen === r.cotizacionOrigen;
}

export function acuseConsolidacionValido(r: ConsolidacionMcp, acuse: unknown) {
  const { data: a } = datosAcuseConsolidacion.safeParse(acuse);
  return !!a && a.origen === r.origen && a.destino === r.destino &&
    a.expedienteOrigen === r.expedienteOrigen && a.expedienteDestino === r.expedienteDestino &&
    a.factura === r.facturaOrigen && a.pago === r.pagoOrigen && a.movimiento === r.movimiento &&
    a.importe === r.importe && a.moneda === r.moneda && destinoCorrecto(r, a);
}
