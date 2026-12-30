/**
 * Barrel público del feature `cliente`.
 */
import { useClienteDocumentos } from "@/features/cliente/hooks/useClienteDocumentos";
export { ClienteFiscalSelects } from "./components/ClienteFiscalSelects";

/** Acceso de lectura al expediente desde otros módulos. */
export const useDocumentosDelCliente = useClienteDocumentos;
