import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { ExpedienteCobro } from "../components/ExpedienteCobro";
import { consultaTesoreria, tesoreria } from "../queryKeys";
import { coincideReparto, consultarExpediente, type PartidaCobro } from "../services/expedienteCobro";
import type { Linea } from "../domain/evidencia";
import { esSoporteRep } from "../domain/soporteRep";

export function useExpedienteCobro(cuenta: string, l: Linea) {
  const [abierto, abrir] = useState(false);
  const sesion = captureAuthDataScope();
  const consulta = useQuery({
    queryKey: consultaTesoreria([...tesoreria.all, "expediente", cuenta, l.id, l.versionLinea], sesion),
    enabled: abierto && l.importe > 0,
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      sesion.assertCurrent();
      return consultarExpediente(l.id);
    },
  });
  const pendiente = (p: PartidaCobro[]) => !consulta.isSuccess || consulta.isFetching || !coincideReparto(consulta.data, p);
  return { abierto, abrir, consulta, pendiente };
}

export function useSoporteDeposito(cuenta: string, linea: Linea, motivo: string, editable: boolean,
  anotar: (nota: string) => void) {
  const panel = useExpedienteCobro(cuenta, linea);
  const abono = linea.importe > 0 && editable && !linea.revision?.historica;
  return {
    lectura: linea.importe > 0 && !abono && <ExpedienteCobro panel={panel} linea={linea} />,
    abono,
    props: abono ? {
      cuenta,
      soportePendiente: panel.pendiente,
      soporteConRep: esSoporteRep(panel.consulta.data?.historial[0]?.motivo ?? ""),
      avisoId: panel.consulta.data?.historial[0]?.id,
      expediente: (partidas: PartidaCobro[], extracto?: string, soloExtracto?: boolean) =>
        <ExpedienteCobro panel={panel} linea={linea} partidas={partidas} motivo={motivo} anotar={anotar} extracto={extracto} soloExtracto={soloExtracto} />,
    } : {},
  };
}
