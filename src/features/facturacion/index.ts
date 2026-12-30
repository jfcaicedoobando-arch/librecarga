/** Intentional read API: implementations may move without changing consumers. */
import { lazy } from "react";
export { fetchVentaFacturadaEmbarques } from "./services/shared/ventaFacturada";
export type { VentaFacturadaRow } from "./services/shared/ventaFacturada";
export { EstadoCuentaModule } from "./estadoCuenta/components/EstadoCuentaModule";
export { TabProyeccion } from "./components/TabProyeccion";
export { CobrosSinConfirmar } from "./components/CobrosSinConfirmar";
export { FacturasHistoricas } from "./components/FacturasHistoricas";
export { DialogCobroLoteCliente } from "./components/DialogCobroLoteCliente";
export { FacturaDownloadButton } from "./components/FacturaDownloadButton";
export { TabProformas } from "./components/TabProformas";
export const AntecedenteCobro = lazy(async () => ({
  default: (await import("./components/refacturacion/TrazabilidadCobro")).AntecedenteCobro,
}));
export { invalidarFacturasYPagos } from "./hooks/invalidarFacturasYPagos";
export { validarCobroLote } from "./services/pagoClienteLote";
