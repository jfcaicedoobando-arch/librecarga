import { Button } from "@/components/ui/button";
import type { SaldoTraspaso } from "@/features/tesoreria/hooks/useSaldoTraspaso";
import { formatCurrency } from "@/lib/formatters";

export function TraspasoSaldoOrigen({ saldo, moneda }: { saldo: SaldoTraspaso; moneda: string }) {
  const { saldo: actual, proyectado, cargando, isError, insuficiente, actualizar } = saldo;
  if (cargando) return <p role="status" className="text-body-sm text-muted-foreground">Consultando el saldo actual de la cuenta origen…</p>;
  return <div className="border-t border-border pt-2 space-y-1 text-body-sm">
    {actual !== null && proyectado !== null ? <>
      {isError && <p role="alert" className="text-warning">No se pudo actualizar el saldo. Se muestra el último disponible.</p>}
      <p>{isError ? "Último saldo conocido" : "Saldo actual de la cuenta origen"}: <strong className="tabular-nums">{formatCurrency(actual, moneda)}</strong></p>
      <p>Saldo proyectado después del cargo y la comisión: <strong className="tabular-nums">{formatCurrency(proyectado, moneda)}</strong></p>
      {insuficiente
        ? <p role="alert" className="text-destructive">Saldo insuficiente. Revisa el monto y la comisión o actualiza el saldo.</p>
        : <p className="text-muted-foreground">Se verificará el saldo de nuevo al registrar el traspaso.</p>}
    </> : <p role="alert" className="text-warning">
      {isError && !saldo.bloqueado
        ? "No se pudo consultar el saldo. Se verificará al registrar el traspaso."
        : "Saldo no disponible para esta cuenta y moneda. Actualiza el saldo antes de registrar."}
    </p>}
    <Button type="button" variant="outline" size="sm" onClick={actualizar}>Actualizar saldo</Button>
  </div>;
}
