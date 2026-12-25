import { lazy } from "react";

export { bridge, label, money, polizaDelAcuse, type Detail } from "./bridge";
export { bridgeKeys } from "./queryKeys";
export { InvoiceStatus } from "./InvoiceStatus";

// Las pantallas de facturas y embarques también importan este módulo.
// Cargar el centro solo al mostrar los casos del equipo operativo.
export const AssignedExceptions = lazy(() =>
  import("./Exceptions").then(({ AssignedExceptions }) => ({ default: AssignedExceptions })),
);
