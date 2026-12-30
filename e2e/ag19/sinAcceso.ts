// Los demás ensayos de Tesorería no tienen acceso al expediente de clientes.
export const useOrganization = () => ({ loading: false, organization: null });
export function useClientesForSelect(): never { throw new Error("Consulta de clientes no prevista"); }
export function useClienteDocumentos(): never { throw new Error("Consulta de documentos no prevista"); }
