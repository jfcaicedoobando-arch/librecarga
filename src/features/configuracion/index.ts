/**
 * Superficie pública del feature `configuracion` (auditoría 2026-08-18, punto 5).
 *
 * Dueño de responsabilidades: `configuracion` = ajustes del tenant.
 * `admin` (consola de plataforma) reutiliza estas piezas SOLO por este barril;
 * `configuracion` nunca importa de `admin` (ver admin-configuracion-cycle.test.ts).
 */
export { parseConfigSafe, plataformaConfigSchema, seguridadConfigSchema, useConfiguracionByOrg, useConfiguracionState, useConfigValue, useUpdateConfiguracion, useUpdateConfiguracionGlobal, useIvaFronteraHabilitada } from "./hooks";
export { agruparConfigPorCategoria } from "./domain/configuracion";
export { META_FACTURACION_CATEGORIA, META_FACTURACION_CLAVE, normalizarMetaFacturacion } from "./domain/metaFacturacion";
export { default as TabEmpresa } from "./components/TabEmpresa";
export { default as TabFacturacion } from "./components/TabFacturacion";
export { default as CierrePeriodoCard } from "./components/CierrePeriodoCard";
export { default as TabPuertos } from "./components/TabPuertos";
export { default as TabOperaciones } from "./components/TabOperaciones";
export { default as TabCompras } from "./components/TabCompras";
export { default as TabComercial } from "./components/TabComercial";
export { esUmbralValido, UMBRAL_APROBACION_SIN_VINCULO_DEFAULT } from "./domain/comprasUmbral";
export { default as TabNavieras } from "./components/TabNavieras";
export { default as TabTiposContenedor } from "./components/TabTiposContenedor";
export { default as TabCatalogos } from "./components/TabCatalogos";
export { default as TabTipoCambioDof } from "./components/TabTipoCambioDof";
export { OrgInfoCard } from "./components/OrgInfoCard";
export { default as MargenMinimoCard } from "./components/MargenMinimoCard";
