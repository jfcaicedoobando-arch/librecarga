import { useCallback, useEffect, useRef, useState } from "react";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { queryKeys } from "@/lib/query";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { consultaTesoreria, tesoreria } from "../queryKeys";
import { decidirPropuesta, leerBandeja, leerConexiones, leerPropuesta, type DecisionMcp, type DetalleMcp, type SesionMcp, type SesionAccesoMcp } from "../services/mcp";

function lecturasConsolidacion(org: string, r?: DetalleMcp["resumen"]) {
  if (r?.accion !== "consolidacion_embarques") return [];
  const { embarques } = queryKeys;
  return [
    embarques.all, queryKeys.cxp.all, queryKeys.compras.all, queryKeys.proveedorFacturas.all,
    queryKeys.pagosProveedor.all, queryKeys.conceptosCosto.all, queryKeys.cotizaciones.all,
    queryKeys.operaciones.stats(org), queryKeys.reportes.all, queryKeys.dashboard.stats,
    queryKeys.dashboardEjecutivo.all, queryKeys.profit.all, queryKeys.presupuesto.all, queryKeys.direccion.all,
    ...[r.origen, r.destino].flatMap(id => [
      embarques.single(id), embarques.documentos(id), embarques.conceptosCosto(id), embarques.conceptosVenta(id),
    ]),
  ];
}

export function useConexionesMcp(sesion: SesionAccesoMcp) {
  return useQuery({
    queryKey: tesoreria.conexionesMcp(sesion.org, sesion.persona),
    queryFn: () => leerConexiones(sesion), retry: false, gcTime: 0, refetchInterval: 30_000,
  });
}

export function useBandejaMcp(s: SesionMcp, enabled = true) {
  const scope = captureAuthDataScope();
  return useQuery({
    queryKey: consultaTesoreria(tesoreria.mcp(s.org, s.persona, s.cuenta, "bandeja"), scope),
    queryFn: async () => {
      const datos = await leerBandeja(s);
      scope.assertCurrent();
      return datos;
    }, enabled, retry: false, gcTime: 0,
  });
}

// La lectura de detalle toma el mismo bloqueo de fila que la decisión. Si se perdió
// la respuesta, sólo esta lectura permite volver a revisar una propuesta pendiente.
async function enviar(s: SesionMcp, decision: DecisionMcp, validar: () => void) {
  if (!navigator.locks) return decidirPropuesta(s, decision);
  return navigator.locks.request("lc-mcp-" + decision.id, { ifAvailable: true }, lock => {
    if (!lock) throw new Error("Hay otra revisión en curso. Comprueba el acuse.");
    validar();
    return decidirPropuesta(s, decision);
  });
}

export function useDetalleMcp(s: SesionMcp, id: string) {
  const client = useQueryClient();
  const scope = captureAuthDataScope();
  const queryKey = consultaTesoreria(tesoreria.mcp(s.org, s.persona, s.cuenta, id), scope);
  const [lecturas, estado] = useState<"listas" | "actualizando" | "incompletas">("listas");
  const envio = useRef<"listo" | "enviando" | "incierto" | "confirmado">("listo");
  const actualizado = useRef("");
  const consulta = useQuery({
    queryKey, retry: false, gcTime: 0, refetchOnMount: "always",
    queryFn: async () => {
      scope.assertCurrent();
      const datos = await leerPropuesta(s, id);
      scope.assertCurrent();
      const previa = client.getQueryData<DetalleMcp>(queryKey);
      if (previa && (previa.version !== datos.version || (previa.acuse && previa.acuse.estado !== datos.acuse?.estado))) {
        throw new Error("La respuesta no corresponde a la versión o decisión confirmada.");
      }
      return datos;
    },
  });
  const decidir = useMutation({
    mutationFn: async (decision: DecisionMcp) => {
      scope.assertCurrent();
      const resultado = await enviar(s, decision, scope.assertCurrent);
      scope.assertCurrent();
      return resultado;
    },
    retry: false,
    onError: () => {
      // RevisarMcp presenta el aviso y la acción de comprobación en el mismo lugar.
      if (scope.isCurrent()) envio.current = "incierto";
    },
    onSuccess: data => {
      if (!scope.isCurrent()) return;
      envio.current = "confirmado";
      actualizado.current = id;
      client.setQueryData(queryKey, data);
      void actualizar();
    },
  });
  function decidirUnaVez(decision: DecisionMcp) {
    if (envio.current !== "listo" || consulta.isFetching || consulta.data?.acuse || !scope.isCurrent()) return;
    envio.current = "enviando";
    decidir.mutate(decision);
  }
  async function comprobar() {
    if (envio.current === "enviando" || decidir.isPending || consulta.isFetching) return;
    const respuesta = await consulta.refetch();
    if (envio.current === "incierto" && scope.isCurrent() && respuesta.isSuccess && !respuesta.data.acuse &&
        respuesta.data.version === decidir.variables?.version) {
      envio.current = "listo";
      decidir.reset();
    }
  }
  const resumen = consulta.data?.resumen;
  const actualizar = useCallback(async () => {
    const sesion = captureAuthDataScope();
    estado("actualizando");
    try {
      const lecturas = lecturasConsolidacion(s.org, resumen);
      await Promise.all([client.invalidateQueries({
        queryKey: tesoreria.all,
        // El detalle ya contiene el acuse validado. No volver a consultarlo
        // ni sustituirlo por un error de una lectura secundaria.
        predicate: q => q.queryKey[1] !== "mcp" || q.queryKey[5] === "bandeja",
      }, { throwOnError: true }), ...lecturas.map(key =>
        client.invalidateQueries({ queryKey: key }, { throwOnError: true }))]);
      if (sesion.isCurrent()) estado("listas");
    } catch {
      if (sesion.isCurrent()) estado("incompletas");
    }
  }, [client, resumen, s.org]);
  const acuse = consulta.data?.acuse;
  useEffect(() => {
    if (!acuse || actualizado.current === acuse.solicitud) return;
    actualizado.current = acuse.solicitud;
    void actualizar();
  }, [acuse, actualizar]);
  return { consulta, decidir, decidirUnaVez, comprobar, lecturas, actualizar };
}
