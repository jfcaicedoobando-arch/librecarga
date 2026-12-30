/**
 * Ola 3 — Acceso a datos del expediente documental del proveedor.
 * Los archivos viven en el bucket privado `documentos`, bajo
 * `proveedores/{proveedor_id}/...`; la tabla `proveedor_documentos` guarda los
 * metadatos (tipo, vigencia, notas) con RLS por organización.
 */
import { z } from "zod";
import { TIPOS_DOCUMENTO_PROVEEDOR } from "@/features/proveedor/domain/documentosProveedor";
import { supabase } from "@/integrations/supabase/client";
import { unwrap, unwrapOr } from "@/lib/supabase/response";
import { getSignedUrl } from "@/services/storage";
import {
  eliminarArchivoExpediente, subirArchivoExpediente, type SubidaDocumento,
} from "@/features/expediente/services/documentos";
import type {
  DocumentoProveedor,
  TipoDocumentoProveedor,
} from "@/features/proveedor/domain/documentosProveedor";

const SELECT =
  "id, proveedor_id, tipo, nombre, archivo, mime_type, tamano_bytes, fecha_documento, fecha_vencimiento, notas, created_at" as const;

export async function fetchProveedorDocumentos(
  proveedorId: string,
): Promise<DocumentoProveedor[]> {
  const filas = await unwrapOr(
    supabase
      .from("proveedor_documentos")
      .select(SELECT)
      .eq("proveedor_id", proveedorId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    [],
  );
  const tipo = z.enum(TIPOS_DOCUMENTO_PROVEEDOR);
  return (filas ?? []).map((r) => ({ ...r, tipo: tipo.parse(r.tipo) }));
}

/** Reexportado: la limpieza del nombre vive en el dominio compartido. */
export { slugArchivo } from "@/features/expediente/domain/expediente";

export interface SubirDocumentoInput extends SubidaDocumento<TipoDocumentoProveedor> {
  proveedorId: string;
}

export async function subirDocumentoProveedor(input: SubirDocumentoInput): Promise<DocumentoProveedor> {
  return subirArchivoExpediente("proveedor", input.proveedorId, input, async (datos) => {
    const fila = await unwrap(
      supabase.from("proveedor_documentos")
        .insert({ organization_id: input.organizationId, proveedor_id: input.proveedorId, ...datos })
        .select(SELECT)
        .single(),
    );
    return fila as DocumentoProveedor;
  });
}

export async function urlDocumentoProveedor(archivo: string): Promise<string> {
  return getSignedUrl(archivo, 300);
}

export function eliminarDocumentoProveedor(doc: { id: string; archivo: string }): Promise<void> {
  return eliminarArchivoExpediente("proveedor", doc);
}
