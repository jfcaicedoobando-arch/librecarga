import { crearFacturaProveedor } from "@/features/cxp/services/proveedorFacturas.crud";
export { DialogNuevaFacturaProveedor } from "@/features/cxp/components/DialogNuevaFacturaProveedor";
export { useNuevaFacturaProveedorForm } from "@/features/cxp/hooks/useNuevaFacturaProveedorForm";
export * from "@/features/cxp/services/propuestaFacturaBuzon";
export * from "@/features/cxp/services/capturaEntrante";
export * from "@/features/cxp/services/facturasEntrantesConceptos";
export * from "@/features/cxp/services/proveedorFacturas.crud";
export * from "./fixture";

export const useCrearFacturaProveedor = () => ({ mutateAsync: crearFacturaProveedor });
