/**
 * Dominio puro del libro maestro de pagos (Tesorería → Pagos).
 *
 * Reúne cobros de clientes, pagos a proveedores y anticipos en una sola lista.
 * Este archivo conserva los totales y re-exporta tipos y filtros, que viven en
 * `libroPagos.tipos.ts` y `libroPagos.filtros.ts` para respetar el límite de
 * 200 líneas por archivo (Power of 10). Sin red ni React.
 */
import Decimal from "decimal.js";
import { sumarMontos } from "@/lib/financial/financialUtils";
import { esEntrada, normalizarTextoPago } from "./libroPagos.filtros";
import { TIPO_PAGO_LABELS } from "./libroPagos.tipos";
import type { PagoLibro, TotalesLibroPagos } from "./libroPagos.tipos";

export type {
  TipoPago, VistaLibroPagos, FiltroConciliacion, FiltroRep,
  PagoLibro, LibroPagos, FiltrosLibroPagos, TotalesLibroPagos,
} from "./libroPagos.tipos";
export {
  FILTROS_LIBRO_PAGOS_INICIALES, VISTA_LABELS,
} from "./libroPagos.tipos";
export {
  normalizarTextoPago, esEntrada, filtrarPagos, metodosDisponibles, monedasDisponibles,
} from "./libroPagos.filtros";

/** Presentación basada en el flag persistido, nunca en la referencia libre. */
export function etiquetaTipoPagoLibro(pago: Pick<PagoLibro, "tipo" | "es_ajuste">): string {
  return pago.es_ajuste ? "Ajuste no monetario" : TIPO_PAGO_LABELS[pago.tipo];
}

/** Normaliza el estado crudo del REP al vocabulario del dominio `rep`. */
export function estadoRepCanonico(crudo: string | null | undefined): string {
  const estado = normalizarTextoPago(crudo ?? "");
  if (estado === "noaplica") return "No aplica";
  if (estado === "timbrado") return "Timbrado";
  if (estado === "cancelado") return "Cancelado";
  return "Pendiente";
}

/**
 * MNY-07: un cobro con REP cancelado ya no representa dinero cobrado vigente
 * (mismo canon que el saldo/estado de la factura). La fila se conserva en la
 * lista y en el filtro "Cancelado", pero no suma en los KPIs.
 */
export function repCancelado(pago: PagoLibro): boolean {
  return pago.tipo === "cobro" && normalizarTextoPago(pago.estado_rep ?? "") === "cancelado";
}

/** Las bajas del lote no son históricos de REP. Sólo llegan sus cobros individuales vigentes. */
export function tratamientoLibro(p: PagoLibro) {
  if (repCancelado(p)) return "Histórico · no suma";
  if (p.es_ajuste) return "Ajuste · no suma";
  if (p.es_anticipo_aplicado) return "Anticipo aplicado · no suma";
  return "Vigente";
}

export function desgloseLibroPagos(pagos: readonly PagoLibro[]) {
  const vigentes = pagos.filter(p => tratamientoLibro(p) === "Vigente");
  const historicos = pagos.filter(repCancelado).length;
  const monedas = [...new Set(vigentes.map(p => p.moneda))].sort();
  const origen = monedas.map(moneda => {
    const grupo = vigentes.filter(p => p.moneda === moneda);
    const cobros = grupo.filter(p => p.tipo === "cobro");
    const lote = cobros.filter(p => p.lote_id);
    const sueltos = cobros.filter(p => !p.lote_id);
    const suma = (filas: PagoLibro[]) => sumarMontos(filas.map(p => p.monto));
    return {
      moneda, cobrado: suma(cobros), lote: suma(lote), individuales: suma(sueltos),
      aplicaciones: lote.length, sueltos: sueltos.length,
      pagado: suma(grupo.filter(p => !esEntrada(p))),
      devuelto: suma(grupo.filter(p => p.tipo === "devolucion_anticipo")),
    };
  });
  return { vigentes: vigentes.length, historicos, excluidos: pagos.length - vigentes.length - historicos, origen };
}

/** Totales en MXN de los pagos visibles (para los KPIs y el pie). */
export function totalesLibroPagos(pagos: readonly PagoLibro[]): TotalesLibroPagos {
  // El equivalente de cada fila conserva los decimales del tipo de cambio.
  // Sólo redondeamos al presentar los totales, igual que en el libro original.
  let cobrado = new Decimal(0);
  let pagado = new Decimal(0);
  let devuelto = new Decimal(0);
  let sinTcCount = 0;
  for (const p of pagos) {
    // Ola 4 · N20: los ajustes no mueven dinero y los anticipos aplicados ya se
    // contaron cuando entró el anticipo; sumarlos infla el flujo de caja.
    if (tratamientoLibro(p) !== "Vigente") continue;
    // MNY-P2.3: sin T/C registrado no se inventa el equivalente en pesos; la
    // fila se cuenta aparte en vez de sumar un importe falso.
    if (p.monto_mxn == null) {
      sinTcCount += 1;
      continue;
    }
    if (p.tipo === "devolucion_anticipo") devuelto = devuelto.plus(p.monto_mxn);
    else if (esEntrada(p)) cobrado = cobrado.plus(p.monto_mxn);
    else pagado = pagado.plus(p.monto_mxn);
  }
  return {
    cobradoMxn: cobrado.toNumber(),
    pagadoMxn: pagado.toNumber(),
    devueltoMxn: devuelto.toNumber(),
    netoMxn: cobrado.plus(devuelto).minus(pagado).toNumber(),
    conteo: pagos.length,
    sinTcCount,
  };
}
