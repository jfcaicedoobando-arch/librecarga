import { z } from "zod";
import type { RegistrarPagoInput } from "../services/pagos";
import type { RegistrarCobroLoteInput } from "../services/pagoClienteLote";

const campos = z.object({
  fecha_pago: z.iso.date(),
  moneda: z.enum(["MXN", "USD", "EUR"]),
  forma_pago: z.string().min(1),
  referencia: z.string().default(""),
  notas: z.string().default(""),
  cuenta_bancaria_id: z.string().nullable().default(null),
});

export const capturaCobro = z.discriminatedUnion("tipo", [
  campos.extend({
    tipo: z.literal("individual"), factura_id: z.string().min(1),
    monto: z.number().positive(), tipo_cambio: z.number().positive(),
    monto_aplicado_factura: z.number().positive(),
  }),
  campos.extend({
    tipo: z.literal("lote"), cliente_id: z.string().min(1), importe_recibido: z.number().positive(),
    tipo_cambio_usd: z.number().positive().nullable().default(null),
    renglones: z.array(z.object({ factura_id: z.string().min(1), monto: z.number().positive() })).min(2),
  }),
]);
export type CapturaCobro = z.infer<typeof capturaCobro>;

export function datosOriginales(p: RegistrarPagoInput | RegistrarCobroLoteInput): CapturaCobro {
  if ("factura_id" in p) return capturaCobro.parse({ ...p, tipo: "individual" });
  const renglones = p.renglones.filter(r => r.monto > 0).sort((a, b) => a.factura_id.localeCompare(b.factura_id));
  return capturaCobro.parse({ ...p, renglones, tipo: "lote" });
}

export function destinoCobro(p: CapturaCobro) {
  return p.tipo === "lote" ? p.cliente_id : p.factura_id;
}
