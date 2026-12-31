/**
 * Ola 4 — Acceso a datos del expediente documental del cliente.
 * Espejo del servicio de proveedor: los archivos viven en el bucket privado
 * `documentos` bajo `clientes/{cliente_id}/...` y la tabla
 * `cliente_documentos` guarda los metadatos con RLS por organización.
 */
import { z } from "zod";
import { TIPOS_DOCUMENTO_CLIENTE } from "@/features/cliente/domain/documentosCliente";
import { supabase } from "@/integrations/supabase/client";
import { unwrap, unwrapOr } from "@/lib/supabase/response";
import { getSignedUrl } from "@/services/storage";
import {
  eliminarArchivoExpediente, subirArchivoExpediente, type SubidaDocumento,
} from "@/features/expediente/services/documentos";
import type {
  DocumentoCliente,
  TipoDocumentoCliente,
} from "@/features/cliente/domain/documentosCliente";

const SELECT =
  "id, cliente_id, tipo, nombre, archivo, mime_type, tamano_bytes, fecha_documento, fecha_vencimiento, notas, created_at" as const;

export async function fetchClienteDocumentos(
  clienteId: string,
): Promise<DocumentoCliente[]> {
  const filas = await unwrapOr(
    supabase
      .from("cliente_documentos")
      .select(SELECT)
      .eq("cliente_id", clienteId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    [],
  );
  const tipo = z.enum(TIPOS_DOCUMENTO_CLIENTE);
  return (filas ?? []).map((r) => ({ ...r, tipo: tipo.parse(r.tipo) }));
}

export interface SubirDocumentoClienteInput extends SubidaDocumento<TipoDocumentoCliente> {
  clienteId: string;
}

export async function subirDocumentoCliente(input: SubirDocumentoClienteInput): Promise<DocumentoCliente> {
  return subirArchivoExpediente("cliente", input.clienteId, input, async (datos) => {
    const fila = await unwrap(
      supabase.from("cliente_documentos")
        .insert({ organization_id: input.organizationId, cliente_id: input.clienteId, ...datos })
        .select(SELECT)
        .single(),
    );
    return fila as DocumentoCliente;
  });
}

export async function urlDocumentoCliente(archivo: string): Promise<string> {
  return getSignedUrl(archivo, 300);
}

export function eliminarDocumentoCliente(doc: { id: string; archivo: string }): Promise<void> {
  return eliminarArchivoExpediente("cliente", doc);
}
