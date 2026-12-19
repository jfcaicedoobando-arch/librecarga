import type { FilaTarifario } from "./tarifarioService";

export const esModoExtra = (modo?: string) => Boolean(modo && modo !== "Marítimo");

function csvContenedor20(f: FilaTarifario, t: FilaTarifario["base"], extra: boolean) {
  return {
    contenedor20: f.tarifa20?.tipo?.code ?? "",
    t20: f.tarifa20?.flete_base ?? (extra ? t.flete_base : ""),
    moneda20: f.tarifa20?.moneda ?? (extra ? t.moneda : ""),
  };
}

function csvMetadata(t: FilaTarifario["base"]) {
  return {
    desde: t.vigente_desde ?? "",
    hasta: t.vigente_hasta ?? "",
    dias: t.dias_libres_demoras ?? "",
    obs: t.notas ?? "",
  };
}

function filaBaseACsv(f: FilaTarifario, origen: string, destino: string, t = f.base) {
  const extra = esModoExtra(t.modo);
  return {
    origen, destino, tipo: extra ? t.modo! : "FCL",
    agente: t.agente?.nombre ?? f.agente, naviera: t.naviera?.name ?? f.naviera,
    ...csvContenedor20(f, t, extra),
    t40: f.tarifa40?.flete_base ?? "", moneda40: f.tarifa40?.moneda ?? "",
    contenedor40: f.tarifa40?.tipo?.code ?? "",
    ...csvMetadata(t),
  };
}

export function aCsv(f: FilaTarifario) {
  const filas = f.tarifa20 || f.tarifa40 ? [filaBaseACsv(f, f.origen, f.destino)] : [];
  for (const t of f.otras) {
    const es40 = t.tipo?.code.startsWith("40");
    const variante = { ...f, tarifa20: es40 ? null : t, tarifa40: es40 ? t : null };
    filas.push(filaBaseACsv(variante, f.origen, f.destino, t));
  }
  return filas;
}
