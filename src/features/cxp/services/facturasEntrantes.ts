/**
 * Servicios del buzón de facturas de proveedor (CxP Inbox).
 * El operador sube el archivo; contabilidad lo captura o lo rechaza.
 *
 * v13.360.0 — Un documento = PDF + XML del mismo CFDI (proveedores mexicanos).
 * v13.361.2 — Tipos en `facturasEntrantes.types.ts` y subidas en
 *             `facturasEntrantesUpload.ts` (Power of 10: ≤ 200 líneas).
 */
import { supabase } from "@/integrations/supabase/client";
import { descargarBlob } from "@/lib/downloadBlob";
import { crearUrlPdf } from "@/lib/pdf/blobPdfUrl";
import {
  BUCKET_CXP_INBOX,
  SELECT_COLS_ENTRANTES,
  type FacturaEntranteRow,
} from "@/features/cxp/services/facturasEntrantes.types";
import { registrarActividad } from "@/services/bitacora/registrar";
import { logClientError } from "@/services/observability/logClientError";
import { limpiarArchivosHuerfanosSeguro } from "@/features/cxp/services/facturasEntrantesDedupe";

export type {
  FacturaEntranteRow,
  SubirFacturaEntranteInput,
} from "@/features/cxp/services/facturasEntrantes.types";
export {
  subirFacturaEntranteConResultado,
  adjuntarXmlFacturaEntrante,
} from "@/features/cxp/services/facturasEntrantesUpload";

export async function listarFacturasEntrantesPorEmbarque(
  embarqueId: string,
): Promise<FacturaEntranteRow[]> {
  const { data, error } = await supabase
    .from("embarque_facturas_entrantes")
    .select(SELECT_COLS_ENTRANTES)
    .eq("embarque_id", embarqueId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function listarFacturasEntrantesPendientes(
  limite = 200,
): Promise<FacturaEntranteRow[]> {
  const { data, error } = await supabase
    .from("embarque_facturas_entrantes")
    .select(SELECT_COLS_ENTRANTES)
    .eq("estado", "por_capturar")
    .is("deleted_at", null)
    .order("created_at", { ascending: true })
    .limit(limite);
  if (error) throw error;
  return data ?? [];
}

/**
 * v13.365.0 — Historial del buzón por estado (`capturada` / `rechazada`).
 * Se usa en las pestañas de sólo lectura de `/compras/buzon`.
 */
export async function listarFacturasEntrantesPorEstado(
  estado: "por_capturar" | "capturada" | "rechazada",
  limite = 200,
): Promise<FacturaEntranteRow[]> {
  const { data, error } = await supabase
    .from("embarque_facturas_entrantes")
    .select(SELECT_COLS_ENTRANTES)
    .eq("estado", estado)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(limite);
  if (error) throw error;
  return data ?? [];
}

/**
 * v13.359.0 — Abre el archivo del buzón sin navegar al dominio del backend.
 *
 * Algunas extensiones (adblockers, DNS filtering corporativo) bloquean la
 * navegación directa al dominio del backend con `ERR_BLOCKED_BY_CLIENT`. Por eso
 * el archivo se descarga como Blob y se abre desde una URL local (`blob:`); si el
 * navegador bloquea la pestaña, se cae a una descarga normal.
 */
export async function abrirFacturaEntrante(
  path: string,
  nombreArchivo: string,
): Promise<void> {
  const { data, error } = await supabase.storage.from(BUCKET_CXP_INBOX).download(path);
  if (error) throw error;
  // El XML no se renderiza en el navegador: se descarga directo.
  if (path.toLowerCase().endsWith(".xml")) {
    descargarBlob(data, nombreArchivo);
    return;
  }
  const blobUrl = crearUrlPdf(data);
  const ventana = window.open(blobUrl, "_blank", "noopener,noreferrer");
  if (!ventana) {
    descargarBlob(data, nombreArchivo);
  }
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
}

/**
 * v13.365.0 — URL local (`blob:`) para la vista previa embebida del buzón.
 * El consumidor debe liberar la URL con `URL.revokeObjectURL` al cerrarla.
 */
export async function urlPreviaFacturaEntrante(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(BUCKET_CXP_INBOX).download(path);
  if (error) throw error;
  // El Blob del almacenamiento suele venir como `application/octet-stream`;
  // sin la etiqueta `application/pdf` Chrome bloquea el visor incrustado.
  return crearUrlPdf(data);
}

/**
 * v13.494.0 — El retiro pasa por la RPC `retirar_factura_entrante`: la RLS de
 * la tabla sólo permite editar documentos `por_capturar`, y también hay que
 * poder retirar los rechazados. La RPC valida rol, organización y que el
 * documento no esté capturado.
 */
export async function eliminarFacturaEntrante(
  row: Pick<FacturaEntranteRow, "id" | "archivo_path" | "xml_path" | "organization_id">,
) {
  const { error } = await supabase.rpc("retirar_factura_entrante", {
    p_documento_id: row.id,
  });
  // JAVASCRIPT-REACT-7G: doble clic o lista desactualizada → el documento ya
  // fue retirado. El estado final es el pedido; no es un fallo (la limpieza de
  // archivos ya la hizo el primer retiro).
  if (error && /^LC_NOT_FOUND/.test(error.message ?? "")) return;
  if (error) throw error;
  const paths = [row.archivo_path, row.xml_path].filter((p): p is string => Boolean(p));
  if (paths.length === 0) return;
  // RFE-10 (Ola 11): el remove antes se ignoraba; si falla, reintenta con la
  // limpieza SEGURA existente (verifica que ninguna fila viva referencie el
  // path — los paths por hash pueden estar compartidos) y deja rastro.
  const { error: errorStorage } = await supabase.storage
    .from(BUCKET_CXP_INBOX)
    .remove(paths);
  if (!errorStorage) return;
  await limpiarArchivosHuerfanosSeguro(paths, row.organization_id);
  logClientError({
    message: `Retiro del buzón ${row.id}: fallo al borrar archivos de storage (${errorStorage.message}); se intentó la limpieza segura.`,
  });
  await registrarActividad({
    modulo: "cxp",
    accion: "retiro_factura_entrante_storage_pendiente",
    entidadId: row.id,
    entidadNombre: row.archivo_path,
  });
}

export {
  capturarFacturaEntrante,
  rechazarFacturaEntrante,
} from "@/features/cxp/services/facturasEntrantesCaptura";
