import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { descargarBlob } from "@/lib/downloadBlob";
import { notifyError } from "@/lib/ui/appFeedback";
import { periodoPdf, type LecturaPdf, type CuentaPdf } from "../domain/estadoPdf";
import { tesoreria } from "../queryKeys";
import { leerEstadoPdf, ErrorLecturaPdf } from "../services/lecturaPdf";
import {
  guardarOriginalPdf, listarEstadosPdf, guardarLecturaPdf, descargarOriginalPdf, reenviarEstadoPdf,
  type EstadoPdf, ErrorEstadoPdf,
} from "../services/estadoPdf";

type Accion =
  | { tipo: "cargar"; archivo: File; desde: string; hasta: string }
  | { tipo: "leer" | "reenviar" | "descargar"; estado: EstadoPdf }
  | { tipo: "guardar"; estado: EstadoPdf; lectura: LecturaPdf };

function mensajeSeguro(error: unknown) {
  if (error instanceof ErrorEstadoPdf) return error.message;
  return "No se completó la operación. Actualiza la lista y revisa los permisos.";
}

export function useEstadoPdf(cuenta: CuentaPdf, mes: string) {
  const cliente = useQueryClient();
  const key = tesoreria.estadosPdf(cuenta.organization_id, cuenta.id, mes);
  const periodo = periodoPdf(mes);
  const [revision, editar] = useState<EstadoPdf | null>(null);
  const [leyendo, leer] = useState("");
  const [aviso, avisar] = useState("");
  const consulta = useQuery({
    queryKey: key,
    queryFn: () => listarEstadosPdf(cuenta.id, periodo.from, periodo.to),
    refetchInterval: (q) => q.state.data?.some((e) => e.deliveredVersion < e.version) ? 30000 : false,
    retry: false,
  });

  async function mostrar(estado: EstadoPdf) {
    await cliente.cancelQueries({ queryKey: key });
    cliente.setQueryData<EstadoPdf[]>(key, (lista = []) => {
      const anterior = lista.find((e) => e.id === estado.id);
      if (anterior && anterior.version > estado.version) return lista;
      return [estado, ...lista.filter((e) => e.id !== estado.id)];
    });
  }

  async function analizar(original: EstadoPdf) {
    if (original.lectura || original.status !== "received") {
      avisar("El original ya tiene una lectura guardada. Se conservó sin cambios.");
      return;
    }
    leer(original.id);
    try {
      const lectura = await leerEstadoPdf(cuenta, original.id);
      // La versión inicial impide reemplazar cambios hechos en otra pestaña durante la llamada.
      const actual = await guardarLecturaPdf(cuenta.id, original.id, original.version, lectura, "ia");
      await mostrar(actual);
      editar(actual);
      avisar("Lectura lista para revisar. Compara el detalle con el PDF antes de comprobar las cifras.");
    } catch (error) {
      const mensaje = error instanceof ErrorLecturaPdf ? error.message : mensajeSeguro(error);
      avisar("PDF guardado. " + mensaje + " Puedes revisar manualmente o reintentar la lectura.");
    } finally {
      leer("");
    }
  }

  const accion = useMutation({
    retry: false,
    mutationFn: async (a: Accion) => {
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
        return descargarBlob(original, "Estado-" + mes + "-" + estado.currency + ".pdf");
      }
      if (a.tipo === "reenviar") {
        const resultado = await reenviarEstadoPdf(cuenta.id, estado.id);
        return mostrar(resultado);
      }
      if (a.tipo === "guardar") {
        const guardado = await guardarLecturaPdf(cuenta.id, estado.id, estado.version, a.lectura, "manual");
        await mostrar(guardado);
        editar(null);
        avisar(guardado.status === "verified"
          ? "Cifras comprobadas. Revisa las propuestas para confirmar los cruces."
          : "Correcciones guardadas. La revisión sigue pendiente.");
        await cliente.invalidateQueries({ queryKey: tesoreria.evidencias(cuenta.id, mes) });
      }
    },
    onError: (error) => {
      const texto = mensajeSeguro(error);
      avisar(texto);
      notifyError(undefined, { title: texto, error: error instanceof ErrorEstadoPdf ? error : new Error(texto) });
    },
    onSettled: () => { void cliente.invalidateQueries({ queryKey: key }); },
  });
  return { accion, consulta, revision, editar, leyendo, aviso };
}
