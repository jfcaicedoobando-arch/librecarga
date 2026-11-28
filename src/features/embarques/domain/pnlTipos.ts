export interface PnlTotalesVenta {
  presupuestada_mxn: number;
  real_mxn: number | null;
  pdte_cobro_mxn: number | null;
}

export interface PnlTotalesCosto {
  presupuestado_mxn: number;
  real_mxn: number | null;
  pdte_pago_mxn: number;
}

export interface PnlPorConcepto {
  concepto: string;
  presupuestado_mxn: number;
  real_mxn: number | null;
  desviacion_mxn: number | null;
}

export interface PnlPorProveedor {
  proveedor_id: string | null;
  proveedor_nombre: string;
  presupuestado_mxn: number;
  real_mxn: number;
  facturas_count: number;
}

export interface PnlCoberturaSeguros {
  evaluada: true;
  vinculados: number;
  completos: number;
  inconsistentes: number;
  sin_atribucion: number;
  asignacion_indeterminada: number;
  sin_valoracion: number;
  insuficientes: number;
}

export interface PnlDocumentacionCostos {
  evaluada: true;
  conceptos: number;
  documentados: number;
  sin_documentar: number;
}

export interface PnlDocumentacionIngresos {
  evaluada: true;
  facturas: number;
  notas_credito_activas: number;
  notas_credito_sin_base: number;
  notas_credito_sin_valoracion: number;
  facturas_sin_valoracion: number;
  repartos_provisionales: number;
  desbordamientos: number;
}

export interface PnlEmbarque {
  embarque_id: string;
  estado_costos: "completo" | "incompleto";
  estado_ingresos: "completo" | "incompleto";
  ingresos_documentacion: PnlDocumentacionIngresos | null;
  margen_real_pct: number | null;
  utilidad_mxn: number | null;
  notas_credito_sin_base: number;
  costo_sin_asignar_mxn: number;
  facturas_sobreasignadas: number;
  costo_sobreasignado_mxn: number;
  seguros_cobertura: PnlCoberturaSeguros | null;
  costos_documentacion: PnlDocumentacionCostos | null;
  tipo_cambio_usd: number;
  tipo_cambio_eur: number;
  venta: PnlTotalesVenta;
  costo: PnlTotalesCosto;
  por_concepto: PnlPorConcepto[];
  por_concepto_costo: PnlPorConcepto[];
  por_proveedor: PnlPorProveedor[];
}
