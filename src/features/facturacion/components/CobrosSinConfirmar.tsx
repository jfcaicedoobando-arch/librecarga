import { useEffect, useReducer } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { queryKeys } from "@/lib/query";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { invalidateProfitDependencies } from "@/features/profit/hooks/invalidateProfitDependencies";
import { estadoCuenta } from "../queryKeys";
import { recuperarCobro } from "../application/registrarCobro";
import { CAMBIO_COBRO, cobroRevertido, listarCobrosPendientes, type CobroPendiente } from "../domain/intentoCobro";

function leerPendientes() {
  try { return listarCobrosPendientes(); } catch { return null; }
}

export function CobrosSinConfirmar({ permiteLote }: { permiteLote: boolean }) {
  const [, actualizar] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    window.addEventListener("storage", actualizar);
    window.addEventListener(CAMBIO_COBRO, actualizar);
    return () => {
      window.removeEventListener("storage", actualizar);
      window.removeEventListener(CAMBIO_COBRO, actualizar);
    };
  }, []);
  const lista = leerPendientes();
  if (!lista) return <p role="alert">No se pudo consultar el último cobro. Verifica el historial antes de registrar otro.</p>;
  if (!lista.length) return null;
  return <Alert>
    <AlertTitle>Cobros sin confirmar</AlertTitle>
    <AlertDescription>
      Usa Recuperar cobro para consultar o completar el depósito con los datos originales, aunque el saldo haya cambiado.
      No vuelvas a registrar el mismo pago.
      {lista.map(p => <Recuperar key={p.id} pendiente={p} permiteLote={permiteLote} />)}
    </AlertDescription>
  </Alert>;
}

function Recuperar({ pendiente, permiteLote }: { pendiente: CobroPendiente; permiteLote: boolean }) {
  const qc = useQueryClient();
  const { datos } = pendiente;
  const lote = datos.tipo === "lote";
  const monto = lote ? datos.importe_recibido : datos.monto;
  const recuperar = useMutation({
    mutationFn: recuperarCobro,
    retry: false,
    onSuccess: () => notifySuccess(undefined, { title: "Cobro confirmado",
      description: "Verifica el historial y, si corresponde, los complementos en REP pendientes." }),
    onError: (error) => notifyError(undefined, {
      title: cobroRevertido(error) ? "El cobro original fue revertido" : "No se pudo confirmar el cobro",
      description: "Revisa el historial de pagos antes de registrar otro depósito.", error,
    }),
    onSettled: () => {
      for (const queryKey of [estadoCuenta.all, queryKeys.facturas.all, queryKeys.facturacion.all,
        queryKeys.cxc.all, queryKeys.bandejas.all, queryKeys.tesoreria.all, queryKeys.comisiones.all]) {
        void qc.invalidateQueries({ queryKey });
      }
      invalidateProfitDependencies(qc);
    },
  });
  return <div className="mt-2 flex flex-wrap items-center gap-2">
    <span>{formatDate(datos.fecha_pago)} · {formatCurrency(monto, datos.moneda)} · {lote
      ? datos.renglones.length + " facturas" : "Una factura"} · {datos.referencia || "Sin referencia"}</span>
    {lote && !permiteLote ? <span>Solicita a Contabilidad que revise el lote.</span> :
      <Button type="button" size="sm" variant="outline" loading={recuperar.isPending}
        onClick={() => recuperar.mutate(pendiente)}>Recuperar cobro</Button>}
  </div>;
}
