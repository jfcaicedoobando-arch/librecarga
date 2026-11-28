import { fetchEmisorReporte } from "@/features/configuracion/services/emisorPdf";
import { LEYENDA_VALUACION_EUR } from "../domain/carteraLeyendas";
import { filasCarteraExport, filasTotalesExport } from "./carteraExport";
import type { FilaCartera, TotalBucket, TotalesCartera } from "../domain/agingCartera";

export interface BloqueCartera {
  titulo: string;
  filas: FilaCartera[];
  buckets: TotalBucket[];
  total: TotalesCartera;
}

export function proyectarBloquesCartera(bloques: readonly BloqueCartera[]) {
  return bloques.map(({ titulo, filas, buckets, total }) => ({
    titulo,
    facturas: filasCarteraExport(titulo, filas),
    totales: filasTotalesExport(buckets, total, titulo),
  }));
}

export async function prepararDocumentoCartera(input: {
  organizationId: string | null;
  fechaCorte: string;
  leyendaTc: string;
  busqueda: string;
  bloques: readonly BloqueCartera[];
}) {
  const { organizationId, bloques, ...documento } = input;
  return {
    ...documento,
    leyendaValuacion: LEYENDA_VALUACION_EUR,
    emisor: await fetchEmisorReporte(organizationId),
    bloques: proyectarBloquesCartera(bloques),
  };
}
