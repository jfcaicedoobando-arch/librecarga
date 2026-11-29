/**
 * Barrel del dominio puro de Tesorería. Cross-cutting calculations sin
 * dependencias a React ni Supabase. Importable desde hooks o services.
 */
export * from "./resumen";
export * from "./flujoProyectado";
export * from "./pagosProgramados";
export * from "./movimientoManual";
export { renglonesFlujoMonedas } from "./flujoMonedas";
export type { RenglonFlujoMoneda } from "./flujoMonedas";
export { totalesLibroPagos } from "./libroPagos";
export type { PagoLibro } from "./libroPagos";
export { montosCuadran } from "./conciliacionMonto";
