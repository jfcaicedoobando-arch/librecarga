/**
 * Cuadrículas compartidas de los renglones de conceptos del paso 3.
 *
 * v13.823.286 — antes cada renglón usaba `grid-cols-12` con `col-span-1` para
 * IVA y para las acciones: el select de IVA quedaba en "0…" y la unidad en
 * "conten…". Ahora las columnas se declaran con anchos explícitos, iguales
 * para USD y MXN, y las columnas CALCULADAS (Subtotal, IVA en pesos) sólo
 * aparecen desde `xl`, igual que en el paso 2.
 */

/** USD: Concepto · Unidad · Cant. · Venta unit. · IVA · Venta total · acciones. */
export const CONCEPTO_GRID_USD =
  "grid gap-2 items-end grid-cols-2 sm:grid-cols-3 lg:grid-cols-[minmax(180px,1fr)_112px_64px_96px_132px_124px_72px]";

/**
 * MXN: mismas columnas que USD + Subtotal e IVA calculados (sólo desde `xl`).
 * El orden de los hijos debe ser: concepto, unidad, cant., venta unit.,
 * tasa IVA, subtotal*, IVA*, venta total, acciones (* con `SOLO_XL`).
 */
export const CONCEPTO_GRID_MXN =
  "grid gap-2 items-end grid-cols-2 sm:grid-cols-3 lg:grid-cols-[minmax(180px,1fr)_112px_64px_96px_132px_124px_72px] " +
  "2xl:grid-cols-[minmax(180px,1fr)_112px_64px_96px_132px_112px_104px_124px_72px]";

/** Columna calculada: se lee en el pie de la sección en pantallas medianas y 1280px. */
export const CONCEPTO_SOLO_XL = "hidden 2xl:block min-w-0";
