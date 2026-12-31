import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { notifySuccess } from "@/lib/ui/appFeedback";
import { queryKeys } from "@/lib/query";
import { resto } from "../domain/evidencia";
import { formatoImporteRevision as importe } from "../domain/import/importesRevision";
import {
  decidirPago, ErrorHistorico, revisarPago, revisarPropuesta,
  type CapturaPago, type OrigenPago, type RevisionPago,
} from "../services/pagoHistorico";

export type PropsPagoHistorico = OrigenPago & { editar?: (sucia: boolean) => void };
export type OpcionesPagoHistorico = PropsPagoHistorico & { org: string; propuesta: string };
const vacio: CapturaPago = { folio: "", importe: "", tipoCambio: "", soporte: "", motivo: "" };
const errorSeguro = (e: unknown) => e instanceof ErrorHistorico ? e.message :
  "No se pudo verificar el resultado. Consulta el historial y la factura antes de reintentar.";

export function usePagoHistorico(op: OpcionesPagoHistorico) {
  const { org, propuesta } = op;
  const sesion = captureAuthDataScope();
  const cliente = useQueryClient();
  const [campos, cambiar] = useState(vacio);
  const [manual, revisar] = useState<RevisionPago>();
  const [aviso, avisar] = useState("");
  const [acuse, terminar] = useState("");
  const [ocupado, esperar] = useState(false);
  const peticion = useRef(false);
  const clave = queryKeys.tesoreria.pagoHistorico(org, sesion.userId, sesion.generation, propuesta, {
    cuenta: op.cuenta, linea: op.linea.id, version: op.linea.versionLinea, documento: op.linea.version, resto: resto(op.linea),
  });
  const consulta = useQuery({
    queryKey: clave,
    enabled: Boolean(propuesta) && !acuse, retry: false, gcTime: 0, staleTime: Infinity,
    queryFn: async () => {
      sesion.assertCurrent();
      const rev = await revisarPropuesta(propuesta, op);
      sesion.assertCurrent();
      return rev;
    },
  });
  const revision = propuesta ? consulta.data?.revision : manual;
  async function enviar(aprobar?: boolean) {
    if (peticion.current || acuse || !sesion.isCurrent()) return;
    peticion.current = true;
    esperar(true);
    avisar("");
    try {
      if (aprobar === undefined) {
        const r = await revisarPago(op, campos);
        if (sesion.isCurrent()) revisar(r);
        return;
      }
      if (!revision) return;
      const r = await decidirPago(org, revision, aprobar);
      if (!sesion.isCurrent()) return;
      const titulo = !r ? "Propuesta rechazada. No se registró ningún pago."
        : "anticipo" in r ? "Anticipo aplicado. Un solo cargo bancario. Embarque " + r.estadoEmbarque + "."
        : "Pago registrado y vinculado. Quedan " + importe(r.remanenteBanco, op.moneda) + " por vincular.";
      terminar(titulo);
      notifySuccess(undefined, { title: titulo });
      op.editar?.(false);
      if (r) {
        for (const queryKey of [queryKeys.tesoreria.all, queryKeys.cxp.all, queryKeys.proveedorFacturas.all,
          queryKeys.bandejas.all, queryKeys.proveedores.all, queryKeys.embarques.all]) {
          void cliente.invalidateQueries({ queryKey, predicate: q => q.queryKey[1] !== clave[1] });
        }
      }
    } catch (e) {
      if (sesion.isCurrent()) avisar(errorSeguro(e));
    } finally {
      peticion.current = false;
      if (sesion.isCurrent()) esperar(false);
    }
  }
  return {
    campos, cambiar, revision, revisar, ocupado, enviar, aviso,
    mensaje: acuse || consulta.data?.estado,
    consultando: consulta.isLoading,
    errorConsulta: consulta.isError ? errorSeguro(consulta.error) : null,
  };
}
