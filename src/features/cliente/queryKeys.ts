import { contactosClienteKeys } from "@/lib/query/contactoClienteKeys";

export const clientes = {
  all: ['clientes'] as const,
  coordinador: (organizationId: string | null, clienteId: string) => ['clientes', 'coordinador', organizationId, clienteId] as const,
  especiales: (organizationId?: string | null) => ['clientes', 'especiales', organizationId] as const,
  list: (filters: Record<string, unknown>) => ['clientes', 'list', filters] as const,
  detail: (id: string) => ['clientes', id] as const,
  select: ['clientes', 'select'] as const,
  selectByOrg: (organizationId?: string | null) => ['clientes', 'select', organizationId] as const,
  contactos: contactosClienteKeys.porCliente,
  documentos: (id: string) => ['clientes', 'documentos', id] as const,
  clientUsers: (id: string) => ['client_users', id] as const,
  embarques: (id: string) => ['clientes', 'embarques', id] as const,
  cotizaciones: (id: string) => ['clientes', 'cotizaciones', id] as const,
  diasCredito: (id: string) => ['clientes', 'dias_credito', id] as const,
  exposicionCredito: (id: string) => ['clientes', 'exposicion_credito', id] as const,
  paraPdf: (id: string) => ['clientes', 'para_pdf', id] as const,
  /** Política de autorización del cliente ("cliente de casa"). */
  autorizacion: (clienteId?: string | null) =>
    ['cliente-autorizacion', clienteId ?? 'none'] as const,
} as const;

export const clienteFinancials = {
  byCliente: (clienteId?: string, includeProfit = true) => ['cliente-financials', clienteId, includeProfit] as const,
} as const;
