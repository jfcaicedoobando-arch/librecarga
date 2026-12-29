export const cxp = {
  reasignacion: (factura: string, clave: string, costo: string, destino?: string) =>
    ["cxp-reasignacion", factura, clave, destino, costo] as const,
  invoice: (id: string, org?: string) => ["cxp", "invoice", org, id] as const,
  cobertura: (id: string, org: string) => ["cxp", "cobertura", org, id] as const,
  all: ["cxp"] as const,
  duplicadoFolio: (org: string, proveedor: string, folio: string, fecha: string) =>
    ["cxp", "duplicado-folio", org, proveedor, folio, fecha] as const,
  vinculablesProveedor: (embarqueId: string | null, proveedorId?: string | null) =>
    ["cxp", "facturas-vinculables-entrante", embarqueId, proveedorId ?? null] as const,
  facturas: (filtros?: unknown) => ["cxp", "facturas", filtros ?? null] as const,
  facturasAbiertasProveedor: (proveedorId?: string | null) =>
    ["cxp", "facturas-abiertas-proveedor", proveedorId ?? null] as const,
  factura: (id?: string | null) => ["cxp", "factura", id] as const,
  facturaEditRow: (id?: string | null) => ["cxp", "factura-edit-row", id] as const,
  conceptosSnapshot: (id?: string | null) => ["cxp", "factura-edit-row", id, "conceptos-snapshot"] as const,
  pagos: (facturaId: string) => ["cxp", "pagos", facturaId] as const,
  pagoLotePreflight: (ids: string[], organizationId?: string | null) =>
    ["cxp", "pago-lote-preflight", organizationId ?? null, ids] as const,
  notasCredito: (facturaId: string) => ["cxp", "notas-credito", facturaId] as const,
  historial: (facturaId?: string | null) => ["cxp", "historial", facturaId ?? null] as const,
  /** Prefijo por fecha: `useCerrarFacturaSinPago` invalida con esta tupla. */
  aging: (fecha?: string | null) => ["cxp", "aging", fecha ?? "hoy"] as const,
  agingByOrg: (fecha?: string | null, organizationId?: string | null) =>
    ["cxp", "aging", fecha ?? "hoy", organizationId] as const,
  pendientesAprobacionCount: ["cxp", "pendientes-aprobacion-count"] as const,
  conceptosCostoAbiertos: (proveedorId?: string | null, organizationId?: string | null) =>
    ["cxp", "conceptos_costo_abiertos", proveedorId ?? null, organizationId ?? null] as const,
  sugerirEmbarques: (proveedorId?: string | null, organizationId?: string | null) =>
    ["cxp", "sugerir_embarques", proveedorId ?? null, organizationId ?? null] as const,
  buscarEmbarques: (term: string, organizationId?: string | null) =>
    ["cxp", "buscar_embarques", term, organizationId ?? null] as const,
  conciliacionCandidatos: (pagoId: string, captura?: {
    fechaPago: string; monto: number; moneda: string; tipoCambio: number | null; cuentaBancariaId: string | null;
  }) => ["cxp", "conciliacion-candidatos", pagoId, ...(captura ? [captura] : [])] as const,
  conceptosCfdi: (facturaId?: string | null) =>
    ["cxp", "conceptos-cfdi", facturaId ?? null] as const,
  // Buzón de facturas de proveedor entregadas por operación.
  facturasEntrantes: ["cxp", "facturas-entrantes"] as const,
  facturasEntrantesEmbarque: (embarqueId: string) =>
    ["cxp", "facturas-entrantes", "embarque", embarqueId] as const,
  facturasEntrantesPendientes: ["cxp", "facturas-entrantes", "pendientes"] as const,
  /** v13.502.0 — Badge del sidebar: documentos por capturar en el buzón. */
  facturasEntrantesPorCapturarCount:
    ["cxp", "facturas-entrantes", "por-capturar-count"] as const,
  /** Key completa del badge por organización (realtime invalida por prefijo). */
  facturasEntrantesPorCapturarCountByOrg: (organizationId?: string | null) =>
    ["cxp", "facturas-entrantes", "por-capturar-count", organizationId ?? "sin-org"] as const,
  facturasEntrantesEstado: (estado: string) =>
    ["cxp", "facturas-entrantes", "estado", estado] as const,
  /** v13.430.1 — Documento del buzón vinculado a una factura de proveedor. */
  facturasEntrantesDeFactura: (facturaId?: string | null) =>
    ["cxp", "facturas-entrantes", "de-factura", facturaId ?? null] as const,
  facturasVinculablesEntrante: (embarqueId?: string | null) =>
    ["cxp", "facturas-vinculables-entrante", embarqueId ?? null] as const,
  /** v13.368.0 — UUID fiscales del buzón que ya existen como factura viva. */
  uuidsCapturados: (uuids: ReadonlyArray<string>) =>
    ["cxp", "buzon", "uuids-capturados", uuids] as const,


} as const;

// Keys de dominios adyacentes que se invalidan desde CxP.
export const proveedorFacturas = {
  all: ["proveedor-facturas"] as const,
} as const;

export const proveedorNotasCredito = {
  all: ["proveedor-notas-credito"] as const,
} as const;

export const pagosProveedor = {
  all: ["pagos-proveedor"] as const,
} as const;

export const proveedorSalud = {
  byId: (proveedorId?: string | null) =>
    ["proveedor", "salud", proveedorId ?? null] as const,
} as const;

export const conceptosCosto = {
  all: ["conceptos-costo"] as const,
  byEmbarque: (embarqueId: string) => ["conceptos-costo", embarqueId] as const,
} as const;
