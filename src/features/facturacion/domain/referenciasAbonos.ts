import { esPagoAnulado } from "@/lib/financial/saldoFactura";

interface Pago {
  id: string;
  organization_id?: string;
  factura_id?: string;
  cuenta_bancaria_id?: string | null;
  lote_id?: string | null;
  estado_rep?: string | null;
  fecha_pago: string;
  monto: string | number;
  moneda: string;
  monto_aplicado_factura: number | string;
}

export function referenciasAbonos(pagos: Pago[], org?: string | null, factura?: string) {
  return pagos.flatMap(p => org && factura && p.organization_id === org && p.factura_id === factura &&
    p.cuenta_bancaria_id && !p.lote_id && !esPagoAnulado(p)
    ? [{ id: p.id, cuenta: p.cuenta_bancaria_id, fecha: p.fecha_pago, monto: Number(p.monto), moneda: p.moneda }] : []);
}
