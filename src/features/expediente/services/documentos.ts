import { supabase } from "@/integrations/supabase/client";
import { limpiarBlobBestEffort } from "@/lib/documentoStorage";
import { unwrap } from "@/lib/supabase/response";
import { registrarActividad } from "@/services/bitacora/registrar";
import { logClientError } from "@/services/observability/logClientError";
import { uploadFile } from "@/services/storage";
import { slugArchivo, type DocumentoExpediente } from "../domain/expediente";

const EXPEDIENTES = {
  cliente: { tabla: "cliente_documentos", carpeta: "clientes", nombre: "Cliente" },
  proveedor: { tabla: "proveedor_documentos", carpeta: "proveedores", nombre: "Proveedor" },
} as const;

type Entidad = keyof typeof EXPEDIENTES;
type Metadatos = Omit<DocumentoExpediente, "id" | "created_at"> & { uploaded_by: string | null };

export interface SubidaDocumento<Tipo extends string = string> {
  organizationId: string;
  tipo: Tipo;
  archivo: File;
  fechaDocumento?: string | null;
  fechaVencimiento?: string | null;
  notas?: string | null;
}

export async function subirArchivoExpediente<T>(
  entidad: Entidad,
  id: string,
  input: SubidaDocumento,
  registrar: (datos: Metadatos) => Promise<T>,
): Promise<T> {
  const { carpeta, nombre } = EXPEDIENTES[entidad];
  const path = `${carpeta}/${id}/${Date.now()}-${slugArchivo(input.archivo.name)}`;
  await uploadFile(path, input.archivo, { contentType: input.archivo.type || undefined });

  try {
    const { data: sesion } = await supabase.auth.getUser();
    return await registrar({
      tipo: input.tipo,
      nombre: input.archivo.name,
      archivo: path,
      mime_type: input.archivo.type || null,
      tamano_bytes: input.archivo.size ?? null,
      fecha_documento: input.fechaDocumento || null,
      fecha_vencimiento: input.fechaVencimiento || null,
      notas: input.notas?.trim() || null,
      uploaded_by: sesion.user?.id ?? null,
    });
  } catch (error) {
    await limpiarBlobBestEffort(path, `subirDocumento${nombre}`);
    throw error;
  }
}

export async function eliminarArchivoExpediente(
  entidad: Entidad,
  doc: Pick<DocumentoExpediente, "id" | "archivo">,
): Promise<void> {
  const { tabla, carpeta, nombre } = EXPEDIENTES[entidad];
  const { data: sesion } = await supabase.auth.getUser();
  const deleted = await unwrap(
    supabase.from(tabla)
      .update({ deleted_at: new Date().toISOString(), deleted_by: sesion.user?.id ?? null })
      .eq("id", doc.id)
      .select("id")
      .maybeSingle(),
  );
  if (!deleted) {
    throw new Error(`No se eliminó el documento del ${entidad}: ya no existe o no tienes permiso.`);
  }

  // El borrado lógico ya se confirmó. Un fallo de limpieza o bitácora no lo revierte.
  await limpiarBlobBestEffort(doc.archivo, `eliminarDocumento${nombre}(${doc.id})`);
  try {
    await registrarActividad({
      modulo: carpeta,
      accion: `eliminar_documento_${entidad}`,
      entidadId: doc.id,
      entidadNombre: doc.archivo,
    });
  } catch (error) {
    logClientError({ message: `Expediente ${entidad}: fallo la bitácora al eliminar el documento ${doc.id}.` });
    console.warn(`[${entidad}Documentos] fallo la bitácora al eliminar doc ${doc.id}`, error);
  }
}
