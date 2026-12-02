import { normalizarTipoCliente } from "@/features/cliente/utils/tipoCliente";
import { leerFlagAutorizacion } from "@/features/cliente/domain/autorizacionCliente";
import type { useClienteDetalleController } from "@/features/cliente/hooks";

type ControllerResult = ReturnType<typeof useClienteDetalleController>;
export type ClienteRow = NonNullable<ControllerResult["cliente"]>;

/** Cuenta contactos secundarios más el contacto principal si está capturado. */
export function contarContactos(secundarios: number, principal?: string | null): number {
  return secundarios + (principal && principal.trim() ? 1 : 0);
}

/** Datos fiscales y de crédito que consume el header de detalle. */
export function mapClienteHeader(cliente: ClienteRow) {
  return {
    id: cliente.id,
    nombre: cliente.nombre,
    rfc: cliente.rfc,
    direccion: cliente.direccion,
    ciudad: cliente.ciudad,
    estado: cliente.estado,
    regimen_fiscal: cliente.regimen_fiscal,
    dias_credito: cliente.dias_credito,
    limite_credito_mxn: cliente.limite_credito_mxn,
    requiere_autorizacion_cotizacion: leerFlagAutorizacion(cliente, "requiere_autorizacion_cotizacion"),
    requiere_autorizacion_proforma: leerFlagAutorizacion(cliente, "requiere_autorizacion_proforma"),
  };
}

/** Valores del formulario de edición de cliente (sin nulos para los inputs). */
export function mapClienteFormulario(cliente: ClienteRow) {
  return {
    nombre: cliente.nombre,
    rfc: cliente.rfc,
    direccion: cliente.direccion,
    ciudad: cliente.ciudad,
    estado: cliente.estado,
    cp: cliente.cp,
    contacto: cliente.contacto,
    email: cliente.email,
    telefono: cliente.telefono,
    regimen_fiscal: cliente.regimen_fiscal ?? "",
    uso_cfdi_default: cliente.uso_cfdi_default ?? "",
    dias_credito: cliente.dias_credito ?? null,
    limite_credito_mxn: cliente.limite_credito_mxn ?? null,
    sin_comision: Boolean(cliente.sin_comision),
    tipo_cliente: normalizarTipoCliente(cliente.tipo_cliente),
    requiere_autorizacion_cotizacion: leerFlagAutorizacion(cliente, "requiere_autorizacion_cotizacion"),
    requiere_autorizacion_proforma: leerFlagAutorizacion(cliente, "requiere_autorizacion_proforma"),
  };
}

/** Sin datos confirmados nunca se muestra deuda cero, tampoco durante un reintento. */
export function mapFinancialSummary(financials: ControllerResult["financials"]) {
  return {
    facturadoMXN: financials?.facturadoMXN ?? null,
    pendienteMXN: financials?.pendienteMXN ?? null,
    profitMXN: financials?.profitMXN ?? null,
    facturasSinTc: financials?.facturasSinTc ?? 0,
    embarquesSinTc: financials?.embarquesSinTc ?? 0,
  };
}
