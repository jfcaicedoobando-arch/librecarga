import { capturaCobro, destinoCobro, type CapturaCobro } from "../domain/capturaCobro";
import { abrirIntentoCobro, type CobroPendiente, ejecutarIntentoCobro, ErrorIntentoCobro } from "../domain/intentoCobro";
import { registrarPagoFactura, type RegistrarPagoInput } from "../services/pagos";
import { registrarPagoClienteLote, type RegistrarCobroLoteInput } from "../services/pagoClienteLote";

type Apertura = ReturnType<typeof abrirIntentoCobro>;
const SIN_CONFIRMACION = "No se confirmó el cobro. Consulta el historial y reintenta con los mismos datos.";

function datosOriginales(p: RegistrarPagoInput | RegistrarCobroLoteInput): CapturaCobro {
  if ("factura_id" in p) return capturaCobro.parse({ ...p, tipo: "individual" });
  const renglones = p.renglones.filter(r => r.monto > 0).sort((a, b) => a.factura_id.localeCompare(b.factura_id));
  return capturaCobro.parse({ ...p, renglones, tipo: "lote" });
}

export async function cobrarFactura(apertura: Apertura, datos: RegistrarPagoInput) {
  const { resultado, recuperado } = await ejecutarIntentoCobro(apertura, {
    destino: datos.factura_id, propuesto: datos.client_request_id,
    contenido: datosOriginales(datos),
    enviar: async (id) => {
      const pago = await registrarPagoFactura({ ...datos, client_request_id: id });
      if (!pago.pagoId) throw new ErrorIntentoCobro(SIN_CONFIRMACION);
      return pago;
    },
  });
  return { ...resultado, recuperado: recuperado || resultado.reintento === true };
}

export async function cobrarLote(apertura: Apertura, datos: RegistrarCobroLoteInput) {
  const filas = datos.renglones.filter(r => r.monto > 0)
    .map(r => [r.factura_id, r.monto] as const).sort(([a], [b]) => a.localeCompare(b));
  const { resultado, recuperado } = await ejecutarIntentoCobro(apertura, {
    destino: datos.cliente_id, propuesto: datos.request_id,
    contenido: datosOriginales(datos),
    enviar: async (id) => {
      const lote = await registrarPagoClienteLote({ ...datos, request_id: id });
      if (!lote?.lote_id || !Array.isArray(lote.pagos) || lote.pagos.length !== filas.length
        || !filas.every(([f]) => lote.pagos.some(p => p.factura_id === f && p.pago_id))) {
        throw new ErrorIntentoCobro(SIN_CONFIRMACION);
      }
      return lote;
    },
  });
  return { ...resultado, recuperado };
}

/** Recupera incluso si la factura quedó liquidada o cambió el saldo del listado. */
export async function recuperarCobro({ id, datos }: CobroPendiente) {
  const apertura = abrirIntentoCobro(datos.tipo, destinoCobro(datos));
  if (!apertura) throw new ErrorIntentoCobro("Vuelve a abrir Cobranza para verificar la operación.");
  const anterior = { ...apertura, recuperarId: id };
  if (datos.tipo === "individual") return cobrarFactura(anterior, { ...datos, client_request_id: id });
  return cobrarLote(anterior, { ...datos, request_id: id });
}
