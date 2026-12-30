import { useQuery } from "@tanstack/react-query";
import { useMutacionDocumento } from "@/features/expediente/hooks/useMutacionDocumento";
import {
  fetchProveedorDocumentos,
  subirDocumentoProveedor,
  eliminarDocumentoProveedor,
} from "@/features/proveedor/services/proveedorDocumentos";
import { proveedores } from "@/features/proveedor/queryKeys";

export function useProveedorDocumentos(proveedorId: string | undefined) {
  return useQuery({
    queryKey: proveedores.documentos(proveedorId ?? ""),
    queryFn: () => fetchProveedorDocumentos(proveedorId!),
    enabled: Boolean(proveedorId),
    staleTime: 60_000,
  });
}

export function useSubirDocumentoProveedor(proveedorId: string) {
  return useMutacionDocumento("subir", subirDocumentoProveedor, proveedores.documentos(proveedorId), "UPLOAD_PROVEEDOR_DOCUMENTO");
}

export function useEliminarDocumentoProveedor(proveedorId: string) {
  return useMutacionDocumento("eliminar", eliminarDocumentoProveedor, proveedores.documentos(proveedorId), "DELETE_PROVEEDOR_DOCUMENTO");
}
