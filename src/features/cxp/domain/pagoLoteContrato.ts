export interface RenglonLote {
  factura_id: string;
  monto: number;
}

export interface RegistrarPagoLoteInput {
  proveedor_id: string;
  fecha_pago: string;
  moneda: string;
  tipo_cambio_usd?: number | null;
  metodo_pago: string;
  referencia: string;
  cuenta_bancaria_id: string | null;
  notas?: string;
  /** Importe real de la transferencia. Debe cuadrar con el reparto. */
  importe_recibido: number;
  /** Llave de idempotencia por intento de registro. */
  request_id?: string | null;
  renglones: RenglonLote[];
}
