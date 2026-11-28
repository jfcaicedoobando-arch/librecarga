const ESTADOS_LISTOS_PARA_CIERRE = new Set(["entregado", "eir", "por liquidar"]);

interface DatosCierre {
  estatus: string;
  autorizado: boolean;
  administrador: boolean;
  validacion?: { puede_cerrar: boolean; checks?: readonly { ok: boolean }[] };
}

export function resolverAccionesCierre({ estatus, autorizado, administrador, validacion }: DatosCierre) {
  const estado = estatus.toLowerCase();
  const esCerrado = estado === "cerrado";
  const listoParaCierre = ESTADOS_LISTOS_PARA_CIERRE.has(estado);
  const checks = validacion?.checks ?? [];
  const pendientes = checks.filter(({ ok }) => !ok).length;
  const ofrecerCierre = !esCerrado && autorizado;
  return {
    esCerrado, listoParaCierre, pendientes, ofrecerCierre,
    puedeReabrir: esCerrado && administrador,
    cierreDisponible: ofrecerCierre && listoParaCierre && validacion?.puede_cerrar === true,
    cierreForzado: ofrecerCierre && listoParaCierre && administrador && validacion?.puede_cerrar === false && pendientes > 0,
  };
}
