import { useEffect, useState } from "react";
import { comenzarLectura, reanudarLectura } from "./lecturasInterrumpidas";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { descargarBlob } from "@/lib/downloadBlob";
import { notifyError } from "@/lib/ui/appFeedback";
import { periodoPdf, type LecturaPdf, type CuentaPdf } from "../domain/estadoPdf";
import type { DecisionPdf } from "../domain/revisionPdf";
import { consultaTesoreria, tesoreria } from "../queryKeys";
import { leerEstadoPdf, ErrorLecturaPdf } from "../services/lecturaPdf";
import {
  guardarOriginalPdf, listarEstadosPdf, guardarLecturaPdf, descargarOriginalPdf, reenviarEstadoPdf, revisarEnServidor,
  type EstadoPdf, ErrorEstadoPdf,
} from "../services/estadoPdf";

type Accion =
  | { tipo: "cargar"; archivo: File; desde: string; hasta: string }
  | { tipo: "leer" | "reenviar" | "descargar"; estado: EstadoPdf }
  | { tipo: "guardar"; estado: EstadoPdf; lectura: LecturaPdf; decision?: DecisionPdf; diferenciaLocal?: boolean };

function mensajeSeguro(error: unknown) {
  if (error instanceof ErrorEstadoPdf) return error.message;
  return "No se completó la operación. Actualiza la lista y revisa los permisos.";
}

export function useEstadoPdf(cuenta: CuentaPdf, mes: string) {
  const cliente = useQueryClient();
  const scope = captureAuthDataScope();
  const key = consultaTesoreria(tesoreria.estadosPdf(cuenta.organization_id, cuenta.id, mes), scope);
  const periodo = periodoPdf(mes);
  const [revision, editar] = useState<EstadoPdf | null>(null);
  const [leyendo, leer] = useState("");
  const [aviso, avisar] = useState("");
  const consulta = useQuery({
    queryKey: key,
    gcTime: 0,
    queryFn: async () => {
      scope.assertCurrent();
      const rows = await listarEstadosPdf(cuenta.id, periodo.from, periodo.to);
      scope.assertCurrent();
      return rows;
    },
    refetchInterval: (q) => q.state.data?.some((e) => e.deliveredVersion < e.version) ? 30000 : false,
    retry: false,
  });

  async function mostrar(estado: EstadoPdf) {
    scope.assertCurrent();
    await cliente.cancelQueries({ queryKey: key });
    scope.assertCurrent();
    cliente.setQueryData<EstadoPdf[]>(key, (lista = []) => {
      const anterior = lista.find((e) => e.id === estado.id);
      if (anterior && (anterior.version > estado.version || anterior.deliveredVersion > estado.deliveredVersion)) return lista;
      return [estado, ...lista.filter((e) => e.id !== estado.id)];
    });
  }

  async function analizar(original: EstadoPdf) {
    scope.assertCurrent();
    if (original.lectura || original.status !== "received") {
      avisar("El original ya tiene una lectura guardada. Se conservó sin cambios.");
      return;
    }
    const finalizar = comenzarLectura(original.id);
    let guardada = false;
    leer(original.id);
    try {
      const { modelReport, ...lectura } = await leerEstadoPdf(cuenta, original.id);
      scope.assertCurrent();
      // La versión inicial impide reemplazar cambios hechos en otra pestaña durante la llamada.
      const actual = await guardarLecturaPdf(cuenta.id, original.id, original.version, lectura, "ia");
      guardada = true;
      await mostrar(actual);
      scope.assertCurrent();
      editar(actual);
      const reporte = modelReport === "model_reported"
        ? "El proveedor informó el modelo usado." : "No se recibió identificación del modelo usado.";
      avisar("Lectura lista para revisar. " + reporte + " Compara el detalle con el PDF antes de comprobar las cifras.");
    } catch (error) {
      if (!scope.isCurrent()) return;
      const mensaje = error instanceof ErrorLecturaPdf ? error.message : mensajeSeguro(error);
      avisar("PDF guardado. " + mensaje + " Puedes revisar manualmente o reintentar la lectura.");
    } finally {
      finalizar(guardada);
      if (scope.isCurrent()) leer("");
    }
  }

  const accion = useMutation({
    retry: false,
    mutationFn: async (a: Accion) => {
      scope.assertCurrent();
      avisar("");
      if (a.tipo === "cargar") {
        const original = await guardarOriginalPdf(cuenta.id, a.archivo, a.desde, a.hasta);
        await mostrar(original);
        return analizar(original);
      }
      const { estado } = a;
      if (a.tipo === "leer") return analizar(estado);
      if (a.tipo === "descargar") {
        const original = await descargarOriginalPdf(cuenta.id, estado.id);
        scope.assertCurrent();
        return descargarBlob(original, "Estado-" + mes + "-" + estado.currency + ".pdf");
      }
      if (a.tipo === "reenviar") {
        const resultado = await reenviarEstadoPdf(cuenta.id, estado.id);
        return mostrar(resultado);
      }
      if (a.tipo === "guardar") {
        let decision = a.decision;
        if (a.lectura.status === "verified" && !decision) {
          const evaluacion = await revisarEnServidor(cuenta.id, estado, a.lectura);
          scope.assertCurrent();
          if (evaluacion.resultado !== "coincidencia" || a.diferenciaLocal) return evaluacion;
          decision = { firma: evaluacion.firma, confirmo: true };
        }
        const guardado = await guardarLecturaPdf(cuenta.id, estado.id, estado.version, a.lectura,
          decision ? { origen: "manual", decision } : "manual");
        await mostrar(guardado);
        scope.assertCurrent();
        editar(null);
        avisar(guardado.status === "verified"
          ? "Cifras comprobadas. Revisa las propuestas para confirmar los cruces. El despacho decide la aplicación contable."
          : "Correcciones guardadas. La revisión sigue pendiente.");
        await cliente.invalidateQueries({ queryKey: tesoreria.evidencias(cuenta.id, mes) });
      }
    },
    onError: (error) => {
      if (!scope.isCurrent()) return;
      const texto = mensajeSeguro(error);
      avisar(texto);
      notifyError(undefined, { title: texto, error: error instanceof ErrorEstadoPdf ? error : new Error(texto) });
    },
    onSettled: () => { if (scope.isCurrent()) void cliente.invalidateQueries({ queryKey: key }); },
  });
  const { mutate, isPending } = accion;
  useEffect(() => {
    if (!consulta.isSuccess || consulta.isFetching || isPending || revision || !scope.isCurrent()) return;
    const estado = consulta.data.find(reanudarLectura);
    if (estado) mutate({ tipo: "leer", estado });
  }, [consulta.data, consulta.isFetching, consulta.isSuccess, isPending, mutate, revision, scope]);
  return { accion, consulta, revision, editar, leyendo, aviso };
}
