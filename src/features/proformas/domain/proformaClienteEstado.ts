import type { ProformaDetalleFull } from "@/features/proformas/types";

export type EstadoClienteProforma = "pendiente" | "aceptada" | "rechazada";

export interface ProformaTimelineFields {
  estadoProforma: string | null;
  facturaId: string | null;
  facturaSecundariaId: string | null;
  estadoCliente: EstadoClienteProforma;
  aceptadaPor: string | null;
  enviadaAt: string | null;
  enviadaPor: string | null;
  aceptadaAt: string | null;
  rechazadaAt: string | null;
  fechaFacturacion: string | null;
}

export function resolveEstadoCliente(raw: string | null | undefined): EstadoClienteProforma {
  return raw === "aceptada" || raw === "rechazada" ? raw : "pendiente";
}

export function resolveProformaTimelineFields(proforma: ProformaDetalleFull): ProformaTimelineFields {
  return {
    estadoProforma: proforma.estado_proforma ?? null,
    facturaId: proforma.factura_id ?? null,
    facturaSecundariaId: proforma.factura_secundaria_id ?? null,
    estadoCliente: resolveEstadoCliente(proforma.estado_cliente),
    aceptadaPor: proforma.aceptada_por ?? null,
    enviadaAt: proforma.enviada_at ?? null,
    enviadaPor: proforma.enviada_por ?? null,
    aceptadaAt: proforma.aceptada_at ?? null,
    rechazadaAt: proforma.rechazada_at ?? null,
    fechaFacturacion: proforma.fecha_facturacion ?? null,
  };
}
