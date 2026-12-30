import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import {
  confirmarAg19, consultarAg19, descargarAvisoAg19, leerAg19, mensajeAg19, prepararAg19,
  type PropuestaAg19, type SolicitudAg19,
} from "@/services/ag19";
import { centavos, type Linea } from "../domain/evidencia";
import { consultaTesoreria, tesoreria } from "../queryKeys";

export type OrigenAg19 = { linea: Linea; cuenta: string; solicitud: string; editar: (sucia: boolean) => void };
export type ConfirmacionAg19 = { pdf: File; ordenante: boolean; fiscal: boolean };

function corresponde(p: PropuestaAg19, { cuenta, linea: l, solicitud }: OrigenAg19) {
  if ((solicitud && p.id !== solicitud) || p.cuenta !== cuenta || p.linea !== l.id || p.fecha !== l.fecha
    || centavos(p.importe) !== centavos(l.importe) || p.importe <= 0 || p.referencia !== l.referencia) {
    throw new Error("AG19_CAMBIO");
  }
  return p;
}

export function useCobroAg19(op: OrigenAg19) {
  const sesion = captureAuthDataScope();
  const cliente = useQueryClient();
  const { cuenta, linea: l, solicitud } = op;
  const [manual, fijar] = useState<PropuestaAg19>();
  const [aviso, avisar] = useState("");
  const [ocupado, ocupar] = useState(false);
  const pendiente = useRef(false);
  const historial = !solicitud && !!l.vinculos.length;
  const consulta = useQuery({
    queryKey: consultaTesoreria([...tesoreria.all, "cobro-erp", cuenta, l.id, l.versionLinea, solicitud], sesion),
    retry: false, gcTime: 0,
    enabled: !!solicitud || historial,
    queryFn: async () => {
      sesion.assertCurrent();
      const lista = solicitud ? [await leerAg19(solicitud)] : await consultarAg19(l.id);
      sesion.assertCurrent();
      return lista.filter(p => solicitud || p.acuse).map(p => corresponde(p, op));
    },
  });
  const propuesta = manual ?? consulta.data?.[0];

  async function ejecutar(accion: () => Promise<void>) {
    if (pendiente.current || !sesion.isCurrent()) return;
    pendiente.current = true;
    ocupar(true);
    avisar("");
    try {
      await accion();
    } catch (error) {
      if (sesion.isCurrent()) avisar(mensajeAg19(error));
    } finally {
      pendiente.current = false;
      if (sesion.isCurrent()) ocupar(false);
    }
  }

  const preparar = (datos: SolicitudAg19) => ejecutar(async () => {
    const resultado = corresponde(await prepararAg19(datos), op);
    sesion.assertCurrent();
    if (resultado.movimiento !== (datos.movimiento ?? null) || resultado.cliente !== (datos.cliente ?? null)) {
      throw new Error("AG19_CAMBIO");
    }
    fijar(resultado);
  });
  const confirmar = ({ pdf, ordenante, fiscal }: ConfirmacionAg19) => ejecutar(async () => {
    if (!propuesta || propuesta.acuse) return;
    const resultado = corresponde(await confirmarAg19(propuesta, pdf, { ordenante, fiscal }), op);
    sesion.assertCurrent();
    if (!resultado.acuse || resultado.id !== propuesta.id) throw new Error("AG19_CAMBIO");
    fijar(resultado);
    op.editar(false);
    await cliente.invalidateQueries({ queryKey: tesoreria.all });
  });
  const descargar = (id: string) => ejecutar(() => descargarAvisoAg19(id));
  return { propuesta, consulta, historial, ocupado, aviso, preparar, confirmar, descargar };
}
