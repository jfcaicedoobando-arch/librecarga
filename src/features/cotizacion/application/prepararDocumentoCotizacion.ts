import type { CotizacionRow } from "../types";
import { cargarEmisorDocumento } from "@/pdf/emisor";
import { fetchTiposContenedor } from "@/features/catalogos/services";
import { fetchEscalasTarifa } from "../services/escalasTarifa";
import { slugifyOrg } from "@/lib/filenames";

export async function prepararDocumentoCotizacion(cotizacion: CotizacionRow, tasaIva: number) {
  const [emisor, tiposContenedor, escalas] = await Promise.all([
    cargarEmisorDocumento(cotizacion.organization_id),
    fetchTiposContenedor(true).catch(() => []),
    cotizacion.modo === "Aéreo" ? fetchEscalasTarifa(cotizacion.tarifa_id).catch(() => undefined) : undefined,
  ]);
  return {
    props: { cotizacion, tasaIva, emisor, tiposContenedor, escalas },
    nombre: `${slugifyOrg(emisor.organizacionNombre || emisor.razonSocial)}_${cotizacion.folio}-cotizacion`,
  };
}
