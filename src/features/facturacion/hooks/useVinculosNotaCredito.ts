import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { subscribeSessionCacheGeneration } from "@/lib/auth/sessionCacheRegistry";
import { facturas } from "../queryKeys";
import {
  AccesoVinculosDenegado, confirmarVinculosNC, RevisionVinculosVencida, revisarVinculosNC, type VistaVinculosNC,
} from "../services/vinculosNotaCredito";
import { invalidarTrasTimbrado } from "./invalidarTrasTimbrado";

const sinAcceso = "No tienes permiso para revisar estos vínculos en la organización activa.";

export function useVinculosNotaCredito(factura: string, nota: string, organizacion: string) {
  const qc = useQueryClient();
  const [scope] = useState(captureAuthOperationScope);
  const vigente = useSyncExternalStore(subscribeSessionCacheGeneration, scope.isCurrent, scope.isCurrent)
    && scope.organizationId === organizacion;
  const [vista, mostrar] = useState<VistaVinculosNC>();
  const [aviso, informar] = useState("");
  const [fallo, reportar] = useState("");
  const [consulta, solicitar] = useState(0);
  const [motivo, escribir] = useState("");
  const [revisado, aceptar] = useState(false);
  const [guardando, guardar] = useState(false);
  const pendiente = useRef(false);

  useEffect(() => {
    if (!vigente || !scope.isCurrent()) return;
    let activo = true;
    void revisarVinculosNC(factura, nota).then(v => {
      if (activo && scope.isCurrent()) mostrar(v);
    }).catch(e => {
      if (!activo || !scope.isCurrent()) return;
      reportar(e instanceof AccesoVinculosDenegado ? sinAcceso : "No se pudieron comprobar los vínculos. Consulta el estado antes de continuar.");
    });
    return () => { activo = false; };
  }, [factura, nota, consulta, scope, vigente]);

  const actualizar = () => {
    mostrar(undefined);
    reportar("");
    aceptar(false);
    escribir("");
    solicitar(i => i + 1);
  };
  const listo = vigente && !fallo && revisado && motivo.trim().length >= 20 && motivo.length <= 400;
  const confirmar = async () => {
    if (!listo || vista?.estado !== "disponible" || pendiente.current || !scope.isCurrent()) return;
    pendiente.current = true;
    guardar(true);
    try {
      const resultado = await confirmarVinculosNC(vista, motivo);
      if (!scope.isCurrent()) return;
      informar("");
      mostrar(resultado);
    } catch (e) {
      if (!scope.isCurrent()) return;
      if (e instanceof AccesoVinculosDenegado) {
        mostrar(undefined);
        reportar(sinAcceso);
        return;
      }
      informar(e instanceof RevisionVinculosVencida
        ? "Cambió la información. Revisa de nuevo los vínculos antes de confirmar."
        : "La respuesta fue incierta. Se volvió a consultar el estado sin repetir la operación.");
      actualizar();
    } finally {
      pendiente.current = false;
      guardar(false);
      if (scope.isCurrent()) {
        void qc.invalidateQueries({ queryKey: facturas.notasCredito(factura) });
        void invalidarTrasTimbrado(qc, factura);
      }
    }
  };
  return { vista, vigente, aviso, fallo, guardando, actualizar, listo, confirmar, motivo, escribir, revisado, aceptar };
}
