/**
 * Lecturas para la carta encomienda: datos del embarque y los archivos
 * privados de la organización (hoja membretada y firma del representante).
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap, unwrapOr } from "@/lib/supabase/response";
import type { DatosCartaEncomienda } from "@/features/embarques/domain/cartaEncomienda";

const COLUMNAS =
  "id, organization_id, modo, tipo, naviera, naviera_id, agente_aduanal_id, buque, viaje, bl_master, contenedor, puerto_origen, puerto_destino, eta, operador" as const;

export interface EmbarqueCartaEncomienda extends DatosCartaEncomienda {
  organizationId: string;
}

export async function fetchDatosCartaEncomienda(embarqueId: string): Promise<EmbarqueCartaEncomienda> {
  const e = await unwrap(
    supabase.from("embarques").select(COLUMNAS).eq("id", embarqueId).is("deleted_at", null).single(),
  );
  const [naviera, agente, contenedores] = await Promise.all([
    e.naviera_id
      ? unwrap(supabase.from("navieras").select("code").eq("id", e.naviera_id).maybeSingle())
      : Promise.resolve(null),
    e.agente_aduanal_id
      ? unwrap(
          supabase.from("agentes_aduanales").select("nombre_completo, patente")
            .eq("id", e.agente_aduanal_id).maybeSingle(),
        )
      : Promise.resolve(null),
    unwrapOr(
      supabase.from("embarque_contenedores").select("numero_contenedor")
        .eq("embarque_id", embarqueId).is("deleted_at", null).order("orden", { ascending: true }),
      [],
    ),
  ]);
  const numeros = contenedores.map((c) => c.numero_contenedor);
  return {
    organizationId: e.organization_id,
    navieraCodigo: naviera?.code ?? null,
    navieraNombre: e.naviera,
    agenteAduanal: agente?.nombre_completo ?? null,
    patente: agente?.patente ?? null,
    buque: e.buque,
    viaje: e.viaje,
    blMaster: e.bl_master,
    contenedores: numeros.length > 0 ? numeros : [e.contenedor],
    puertoOrigen: e.puerto_origen,
    puertoDestino: e.puerto_destino,
    eta: e.eta,
    correoEjecutivo: e.operador,
  };
}

const BUCKET = "membretes";

function aDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onload = () => resolve(String(lector.result));
    lector.onerror = () => reject(lector.error ?? new Error("No se pudo leer el archivo."));
    lector.readAsDataURL(blob);
  });
}

async function descargarImagen(ruta: string): Promise<string> {
  const { data, error } = await supabase.storage.from(BUCKET).download(ruta);
  if (error || !data) {
    throw new Error(
      "Tu empresa aún no tiene configurada la hoja membretada y la firma para la carta encomienda, o tu rol no puede usarlas.",
      { cause: error ?? undefined },
    );
  }
  return aDataUrl(data);
}

export interface ArchivosCartaEncomienda {
  hojaMembretada: string;
  firma: string;
}

export async function fetchArchivosCartaEncomienda(organizationId: string): Promise<ArchivosCartaEncomienda> {
  const carpeta = `${organizationId}/carta-encomienda`;
  const [hojaMembretada, firma] = await Promise.all([
    descargarImagen(`${carpeta}/hoja-membretada.jpg`),
    descargarImagen(`${carpeta}/firma.png`),
  ]);
  return { hojaMembretada, firma };
}
