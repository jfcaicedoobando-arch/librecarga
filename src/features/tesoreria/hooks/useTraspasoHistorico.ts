import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { notifySuccess } from "@/lib/ui/appFeedback";
import { consultaTesoreria, tesoreria } from "../queryKeys";
import type { DetalleFx, ParFx, SeleccionFx, VistaFx } from "../domain/traspasoHistorico";
import { avisoFx, consultarDetalleFx, consultarFx, decidirFx, revisarFx, type DecisionFx } from "../services/traspasoHistorico";

export function useDetalleHistorico(id: string) {
  const sesion = captureAuthDataScope();
  return useQuery({
    queryKey: consultaTesoreria([...tesoreria.pagoDetalle("traspaso", id), "historial"], sesion),
    gcTime: 0, retry: false,
    queryFn: async () => {
      sesion.assertCurrent();
      const detalle = await consultarDetalleFx(id);
      sesion.assertCurrent();
      return detalle;
    },
  });
}

export function useTraspasoHistorico(op: SeleccionFx, solicitud: string, editar?: (sucia: boolean) => void) {
  const sesion = captureAuthDataScope();
  const cliente = useQueryClient();
  const [vista, mostrar] = useState<VistaFx>();
  const [error, avisar] = useState("");
  const [ocupado, esperar] = useState(false);
  const [acuse, guardar] = useState<DetalleFx | null>();
  const exclusividad = useRef(false);
  const version = op.linea.versionLinea ?? String(op.linea.version);
  const consulta = useQuery({
    queryKey: consultaTesoreria(tesoreria.traspasoHistorico(op.cuenta, op.linea.id, version, solicitud), sesion),
    gcTime: 0, retry: false, refetchOnWindowFocus: false,
    queryFn: async () => {
      sesion.assertCurrent();
      const expediente = await consultarFx(op, solicitud);
      sesion.assertCurrent();
      return expediente;
    },
  });
  async function solicitar(accion: DecisionFx | { accion: "vista"; par: ParFx }) {
    if (exclusividad.current || !sesion.isCurrent()) return;
    exclusividad.current = true;
    avisar("");
    esperar(true);
    try {
      if (accion.accion === "vista") {
        const respuesta = await revisarFx(op, accion.par);
        if (sesion.isCurrent()) mostrar(respuesta);
        return;
      }
      const respuesta = await decidirFx(op, accion);
      if (!sesion.isCurrent()) return;
      guardar(respuesta);
      mostrar(undefined);
      editar?.(false);
      const title = !respuesta ? "Propuesta rechazada." : respuesta.estado === "revertido"
        ? "Traspaso revertido en ambas cuentas." : "Traspaso registrado y vinculado en ambas cuentas.";
      notifySuccess(undefined, { title });
      await cliente.invalidateQueries({ queryKey: tesoreria.all });
    } catch (e) {
      if (sesion.isCurrent()) avisar(avisoFx(e));
    } finally {
      exclusividad.current = false;
      if (sesion.isCurrent()) esperar(false);
    }
  }
  return { consulta, vista, error, acuse, ocupado, solicitar,
    volver: () => { avisar(""); mostrar(undefined); editar?.(false); } };
}
