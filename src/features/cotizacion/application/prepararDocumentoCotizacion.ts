import type { CotizacionRow } from "../types";
import { cargarEmisorDocumento } from "@/pdf/emisor";
import { fetchTiposContenedor } from "@/features/catalogos/services";
import { fetchEscalasTarifa } from "../services/escalasTarifa";
import { fetchInicioTarifa } from "../services/handoverProgramado";
import { hoyMx } from "@/lib/date/mx";
import { tarifaYaInicia } from "../domain/handoverProgramado";
import { slugifyOrg } from "@/lib/filenames";

export async function prepararDocumentoCotizacion(cotizacion: CotizacionRow, tasaIva: number) {
  const [emisor, tiposContenedor, escalas, inicio] = await Promise.all([
    cargarEmisorDocumento(cotizacion.organization_id),
    fetchTiposContenedor(true).catch(() => []),
    cotizacion.modo === "Aéreo" ? fetchEscalasTarifa(cotizacion.tarifa_id).catch(() => undefined) : undefined,
    cotizacion.modo === "Marítimo" ? fetchInicioTarifa(cotizacion.tarifa_id).catch(() => null) : null,
  ]);
  const inicioTarifa = tarifaYaInicia(inicio, hoyMx()) ? null : inicio;
  return {
    props: { cotizacion, tasaIva, emisor, tiposContenedor, escalas, inicioTarifa },
    nombre: `${slugifyOrg(emisor.organizacionNombre || emisor.razonSocial)}_${cotizacion.folio}-cotizacion`,
  };
}
