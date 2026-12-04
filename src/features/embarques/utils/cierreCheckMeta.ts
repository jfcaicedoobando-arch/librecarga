/**
 * v13.89.2 — Metadatos por regla del checklist de cierre.
 * v13.89.4 — Formatters movidos a `cierreCheckFormatters.ts`.
 * v13.387.2 — Constructores de ruta movidos a `cierreCheckRutas.ts`.
 */

import {
  fmtCxc, fmtCxp, fmtDocs, fmtMargen, fmtVentaPendientes,
  fmtSinFactura, fmtContenedores, fmtContenedoresFechas, fmtRepPendientes,
  fmtComisionesNoDefinitivas, fmtMargenMinimoPct,
  fmtEntrantesPendientes, fmtEntrantesEvidencia,
} from "./cierreCheckFormatters";
import { buildRuta, rutaContenedores, rutaComisiones } from "./cierreCheckRutas";
import type { FaseCierreId } from "./cierreCheckFases";

export type ResponsableCierre =
  | "Contador" | "Tesorero" | "Cobranza" | "Auxiliar contable"
  | "Coordinador logístico" | "Operador" | "Ventas" | "Sistema";

export interface CierreCheckMeta {
  label: string;
  /**
   * v13.381.0 — Explicación corta y en lenguaje llano de QUÉ valida la regla.
   * Se muestra siempre (aunque el check esté en OK) para que el operador
   * entienda la diferencia entre reglas parecidas.
   */
  descripcion?: string;
  responsable: ResponsableCierre;

  /**
   * Ruta destino (relativa a la app) o null si no aplica acción.
   * v13.385.0 — recibe `expediente` para poder enlazar a módulos externos al
   * detalle del embarque (p. ej. `/comisiones?q=<expediente>`).
   */
  ruta: ((embarqueId: string, detalle?: unknown, expediente?: string) => string) | null;
  ctaLabel: string;
  formatDetalle: (detalle: unknown) => string | null;
  /** v13.361.0 — Fase del ciclo de vida del embarque a la que pertenece. */
  fase: FaseCierreId;
  /** v13.361.0 — Orden dentro de la fase. */
  orden: number;
}


const cxc: CierreCheckMeta = { label: "Cuentas por cobrar al día", descripcion: "Verifica que las facturas de venta del embarque no tengan saldo pendiente. No implica un cobro si no hay facturas aplicables.", responsable: "Cobranza", ruta: buildRuta("facturacion", "cxc"), ctaLabel: "Ir a Proforma", formatDetalle: fmtCxc, fase: "cobranza", orden: 1 };
const cxp: CierreCheckMeta = { label: "Cuentas por pagar al día", descripcion: "Verifica que las facturas de proveedor del embarque no tengan saldo pendiente. No implica un pago si no hay facturas aplicables.", responsable: "Tesorero", ruta: buildRuta("costos", "cxp"), ctaLabel: "Ir a Costos", formatDetalle: fmtCxp, fase: "cobranza", orden: 3 };

const docs: CierreCheckMeta = { label: "Documentos requeridos completos", responsable: "Coordinador logístico", ruta: buildRuta("documentos", "faltantes"), ctaLabel: "Ir a Documentos", formatDetalle: fmtDocs, fase: "documentos", orden: 1 };

const META: Record<string, CierreCheckMeta> = {
  cxc_sin_pendientes: cxc,
  cxc_cobrada: cxc,
  cxp_sin_pendientes: cxp,
  cxp_pagada: cxp,
  documentos_completos: docs,
  docs_completos: docs,
  // v13.347.0 — Buzón CxP fusionado en la pestaña Costos.
  // Secuencia: 1) archivo o factura directa · 2) buzón capturado · 3) costos vinculados.
  facturas_entrantes_evidencia: {
    label: "Paso 1 · Cada proveedor tiene archivo recibido o factura vigente registrada",
    descripcion:
      "Verifica que cada proveedor con costos tenga un archivo en el buzón o una factura vigente capturada y vinculada a sus costos. Este control no confirma que haya un PDF o XML adjunto a una factura capturada manualmente. Los costos sin proveedor ni factura vinculada quedan pendientes.",

    responsable: "Operador",
    ruta: buildRuta("costos", "facturas-entrantes"), ctaLabel: "Ir a Costos",
    formatDetalle: fmtEntrantesEvidencia, fase: "costos", orden: 1,
  },
  facturas_entrantes_capturadas: {
    label: "Paso 2 · Facturas del buzón capturadas en el sistema",
    descripcion:
      "Revisa que no queden archivos del buzón en «Por capturar» y que el buzón no esté vacío habiendo costos sin factura. Aquí el documento recibido se vuelve factura de proveedor con folio, montos e impuestos.",

    responsable: "Auxiliar contable",
    ruta: buildRuta("costos", "facturas-entrantes"), ctaLabel: "Ir a Costos",
    formatDetalle: fmtEntrantesPendientes, fase: "costos", orden: 2,
  },

  pnl_margen_minimo: {
    label: "Utilidad mínima alcanzada", responsable: "Ventas",
    ruta: buildRuta("pnl", "utilidad"), ctaLabel: "Ver P&L", formatDetalle: fmtMargen, fase: "rentabilidad", orden: 1,
  },
  comision_calculada: {
    label: "Comisión devengada calculada", responsable: "Sistema",
    descripcion:
      "La comisión se devenga al cobrar la factura del cliente. Se consulta en el módulo Comisiones, filtrado por el expediente de este embarque.",
    ruta: rutaComisiones, ctaLabel: "Ir a Comisiones", formatDetalle: () => null, fase: "rentabilidad", orden: 3,
  },
  contenedores_datos_completos: {
    label: "Datos de contenedores capturados (peso y volumen)", responsable: "Operador",
    ruta: rutaContenedores, ctaLabel: "Ir a Resumen", formatDetalle: fmtContenedores, fase: "operacion", orden: 1,
  },
  contenedores_fechas_completas: {
    label: "Fechas de descarga y devolución capturadas", responsable: "Operador",
    ruta: rutaContenedores, ctaLabel: "Ir a Resumen", formatDetalle: fmtContenedoresFechas, fase: "operacion", orden: 2,
  },
  venta_conceptos_facturados: {
    label: "Todos los conceptos de venta facturados", responsable: "Contador",
    ruta: buildRuta("facturacion", "venta-pendientes"), ctaLabel: "Ir a Proforma",
    formatDetalle: fmtVentaPendientes, fase: "facturacion", orden: 1,
  },
  costo_conceptos_con_factura: {
    label: "Paso 3 · Cada costo está ligado a su factura de proveedor",
    descripcion:
      "Recorre los conceptos de costo del embarque y verifica que cada uno esté vinculado a una factura de proveedor vigente. Es el candado final: evita costos sin comprobante.",
    responsable: "Auxiliar contable",
    ruta: buildRuta("costos", "costo-sin-factura"), ctaLabel: "Ir a Costos",
    formatDetalle: fmtSinFactura, fase: "costos", orden: 3,
  },

  // v13.90.8 — `costos_liquidados` se eliminó del RPC: la liquidación ahora se deriva
  // automáticamente desde `pagos_proveedor` y queda cubierta por la regla `cxp_pagada`.
  // v13.382.0 — El REP se timbra DESPUÉS de recibir el pago del cliente, así que vive
  // en la fase de Cobranza (entre "cobramos" y "pagamos"), no en Facturación al cliente.
  rep_pendientes: {
    label: "Complementos de Pago (REP) timbrados",
    descripcion:
      "Por cada pago recibido del cliente sobre una factura a crédito (PPD) el SAT exige un Complemento de Pago. Se timbra después de registrar el cobro.",
    responsable: "Contador",
    ruta: buildRuta("facturacion", "cxc"),
    ctaLabel: "Ir a Proforma",
    formatDetalle: fmtRepPendientes,
    fase: "cobranza",
    orden: 2,
  },
  // B-042: nombres actuales emitidos por validar_cierre_embarque
  // (migración 20260723051800). Los legacy se conservan para caché histórica.
  rep_timbrados: {
    label: "Complementos de Pago (REP) timbrados",
    descripcion:
      "Por cada pago recibido del cliente sobre una factura a crédito (PPD) el SAT exige un Complemento de Pago. Se timbra después de registrar el cobro.",
    responsable: "Contador",
    ruta: buildRuta("facturacion", "cxc"),
    ctaLabel: "Ir a Proforma",
    formatDetalle: fmtRepPendientes,
    fase: "cobranza",
    orden: 2,
  },

  comisiones_definitivas: {
    label: "Comisiones devengadas definitivas",
    responsable: "Sistema",
    descripcion:
      "Ninguna comisión de este embarque queda en cálculo provisional. Se revisa en el módulo Comisiones, filtrado por el expediente.",
    ruta: rutaComisiones,
    ctaLabel: "Ir a Comisiones",
    formatDetalle: fmtComisionesNoDefinitivas,
    fase: "rentabilidad",
    orden: 4,
  },
  margen_minimo: {
    label: "Margen mínimo alcanzado",
    responsable: "Ventas",
    ruta: buildRuta("pnl", "utilidad"),
    ctaLabel: "Ver P&L",
    formatDetalle: fmtMargenMinimoPct,
    fase: "rentabilidad",
    orden: 2,
  },
};

const FALLBACK: CierreCheckMeta = {
  label: "Validación pendiente",
  responsable: "Sistema",
  ruta: null,
  ctaLabel: "",
  // v13.320.36 (B-042) — Nunca exponer JSON crudo al usuario en el checklist.
  formatDetalle: () => null,
  fase: "otros",
  orden: 99,
};

export function getCierreCheckMeta(regla: string): CierreCheckMeta {
  return META[regla] ?? { ...FALLBACK, label: regla };
}
