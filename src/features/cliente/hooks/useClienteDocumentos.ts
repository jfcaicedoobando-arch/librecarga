import { useQuery } from "@tanstack/react-query";
import { useMutacionDocumento } from "@/features/expediente/hooks/useMutacionDocumento";
import {
  fetchClienteDocumentos,
  subirDocumentoCliente,
  eliminarDocumentoCliente,
} from "@/features/cliente/services/clienteDocumentos";
import { clientes } from "@/features/cliente/queryKeys";

export function useClienteDocumentos(clienteId: string | undefined) {
  return useQuery({
    queryKey: clientes.documentos(clienteId ?? ""),
    queryFn: () => fetchClienteDocumentos(clienteId!),
    enabled: Boolean(clienteId),
    staleTime: 60_000,
  });
}

export function useSubirDocumentoCliente(clienteId: string) {
  return useMutacionDocumento("subir", subirDocumentoCliente, clientes.documentos(clienteId), "UPLOAD_CLIENTE_DOCUMENTO");
}

export function useEliminarDocumentoCliente(clienteId: string) {
  return useMutacionDocumento("eliminar", eliminarDocumentoCliente, clientes.documentos(clienteId), "DELETE_CLIENTE_DOCUMENTO");
}
