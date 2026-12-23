import { roundMoney } from "@/lib/financial/financialUtils";
import { useSaldosCuentas } from "./useTesoreriaCuentas";

/** La proyección y el envío usan el mismo saldo. La RPC lo vuelve a validar bajo bloqueo. */
export function useSaldoTraspaso(origen: { id: string; moneda: string } | undefined, cargo: number) {
  const { data, isLoading, isFetching, isPlaceholderData, isError, refetch } = useSaldosCuentas();
  const cargando = isLoading || isFetching || isPlaceholderData;
  const cuenta = !isPlaceholderData && origen
    ? data?.find((c) => c.id === origen.id && c.moneda === origen.moneda)
    : undefined;
  const saldo = cuenta && Number.isFinite(cuenta.saldo) ? roundMoney(cuenta.saldo) : null;
  const proyectado = saldo === null ? null : roundMoney(saldo - cargo);
  // Una actualización fallida conserva el último déficit conocido. Si la consulta
  // inicial falló sin datos, el servidor aún puede validar el saldo al registrar.
  const insuficiente = proyectado !== null && proyectado < 0;
  const falloInicial = isError && data === undefined;
  const bloqueado = cargando || insuficiente || (saldo === null && !falloInicial);
  return { saldo, proyectado, cargando, insuficiente, bloqueado, isError, actualizar: () => void refetch() };
}

export type SaldoTraspaso = ReturnType<typeof useSaldoTraspaso>;
