import { ReglaNegocioError } from '@/lib/errors/reglaNegocio';
import { supabase } from '@/integrations/supabase/client';
import { uploadFile } from '@/services/storage/index';
import { buildEmbarqueDocOrgPath } from '@/services/storage/orgPath';
import { registrarActividad } from '@/services/bitacora/registrar';
import type { TablesInsert } from '@/integrations/supabase/types';


type DocumentoEstado = TablesInsert<'documentos_embarque'>['estado'];

export { uploadDocumentoEmbarque,  } from './documentos/uploadDocumentoEmbarque';

export async function resolverExpediente(
  blMaster: string | undefined | null,
  tipoOperacion: string,
): Promise<string> {
  if (blMaster && blMaster.trim()) {
    const { data, error } = await supabase.rpc('resolver_expediente_por_bl', {
      _bl_master: blMaster.trim(),
      _tipo_op: tipoOperacion,
    });
    if (error || !data) {
      throw new Error(error?.message || 'No se pudo resolver el número de referencia.');
    }
    return data;
  }

  const { data, error } = await supabase.rpc('generar_expediente', {
    tipo_op: tipoOperacion as 'Cross Trade' | 'Exportación' | 'Importación' | 'Intra USA' | 'Nacional',
  });
  if (error || !data) {
    throw new Error(error?.message || 'No se pudo generar el número de referencia.');
  }
  return data;
}

export async function subirDocumentosEmbarque(
  expediente: string,
  documentosChecklist: { nombre: string }[],
  archivos: Record<string, File>,
): Promise<{ nombre: string; archivo?: string }[]> {
  const tareas = documentosChecklist.map(async (doc) => {
    const file = archivos[doc.nombre];
    if (file) {
      // v13.420.0: la ruta arranca con el organization_id para cumplir la RLS
      // del bucket `documentos` (el embarque aún no existe en este punto).
      const ruta = await buildEmbarqueDocOrgPath(expediente, doc.nombre, file.name);
      await uploadFile(ruta, file);
      return { nombre: doc.nombre, archivo: ruta };
    }
    return { nombre: doc.nombre };

  });

  return Promise.all(tareas);
}


export async function deleteDocumentoEmbarque(docId: string, archivoPath?: string): Promise<void> {
  // Desadjuntar: limpiamos el archivo y reseteamos estado a 'Pendiente' para
  // conservar el renglón del checklist y permitir un nuevo upload. La fila no
  // debe eliminarse (soft delete) — sólo se elimina el adjunto en sí.
  const { data: updated, error } = await supabase
    .from('documentos_embarque')
    .update({ archivo: null, estado: 'Pendiente' as DocumentoEstado })
    .eq('id', docId)
    .select('id');
  if (error) throw error;
  if (!updated || updated.length === 0) {
    throw new Error('No se pudo eliminar el adjunto (sin permisos o el documento ya no existe).');
  }

  await registrarActividad({
    modulo: 'documentos',
    accion: 'desadjuntar_documento',
    entidadId: docId,
    detalles: { archivo: archivoPath ?? null },
  });

  // Limpieza best-effort del blob en storage: si falla no bloqueamos la UI.
  if (archivoPath) {
    try {
      const { deleteFile } = await import('@/services/storage/index');
      await deleteFile(archivoPath);
    } catch {
      // Ignorado: el objeto puede no existir o ya estar huérfano.
    }
  }
}

const DOC_NOMBRE_DUPLICADO = /documentos_embarque_unico_por_nombre/i;

export async function createDocumentoEmbarqueRow(params: {
  embarqueId: string;
  nombre: string;
  notas?: string;
}): Promise<void> {
  // Si se pierde la respuesta, sólo este UUID permite confirmar nuestro propio INSERT.
  const id = crypto.randomUUID();
  const { error, status } = await supabase
    .from("documentos_embarque")
    .insert({
      id,
      embarque_id: params.embarqueId,
      nombre: params.nombre,
      estado: "Pendiente",
      notas: params.notas ?? null,
    });
  // Sentry JAVASCRIPT-REACT-86: nombre repetido es dato del usuario, no falla.
  if (error && error.code === "23505" && DOC_NOMBRE_DUPLICADO.test(error.message ?? "")) {
    throw new ReglaNegocioError(
      `Este embarque ya tiene un documento llamado «${params.nombre}». Usa otro nombre o sube el archivo en el documento que ya existe.`,
    );
  }
  if (error) {
    if (status !== 0 && (error.code || !/failed to fetch|network|load failed/i.test(error.message))) throw error;
    const confirmacion = await supabase.from("documentos_embarque").select("id")
      .eq("embarque_id", params.embarqueId).eq("id", id).is("deleted_at", null).maybeSingle();
    if (confirmacion.error || confirmacion.data?.id !== id) {
      throw new Error("No pudimos confirmar el registro. Revisa tu conexión y actualiza la lista de documentos antes de reintentar.", { cause: error });
    }
  }
  await registrarActividad({
    modulo: 'documentos',
    accion: 'agregar_documento_checklist',
    entidadId: params.embarqueId,
    entidadNombre: params.nombre,
  });
}

/**
 * Marca un documento como "No aplica" (o lo revierte a "Pendiente").
 * Sólo permitido cuando no hay archivo adjunto. No se permite marcar como
 * "No aplica" un documento obligatorio (ej. "BL Master") — esa validación
 * vive en la UI; el servicio sólo aplica la mutación.
 */
export async function setDocumentoEstadoNoAplica(
  docId: string,
  noAplica: boolean,
): Promise<void> {
  const nuevoEstado: DocumentoEstado = noAplica ? 'No aplica' : 'Pendiente';
  const { data: updated, error } = await supabase
    .from('documentos_embarque')
    .update({ estado: nuevoEstado, archivo: null })
    .eq('id', docId)
    .is('archivo', null)
    .select('id');
  if (error) throw error;
  if (!updated || updated.length === 0) {
    throw new ReglaNegocioError('No se pudo actualizar el documento (verifica que no tenga archivo adjunto).');
  }
  await registrarActividad({
    modulo: 'documentos',
    accion: noAplica ? 'marcar_no_aplica' : 'revertir_a_pendiente',
    entidadId: docId,
  });
}

/**
 * Rechaza un documento adjunto (O5.3): la RPC limpia el archivo, deja el
 * motivo en las notas, marca el estado `Rechazado` y notifica a quien creó el
 * embarque para que vuelva a subirlo correctamente.
 */
export async function rechazarDocumentoEmbarque(
  docId: string,
  motivo: string,
): Promise<void> {
  const { error } = await supabase.rpc('rechazar_documento_embarque', {
    _doc_id: docId,
    _motivo: motivo,
  });
  if (error) throw error;
}
