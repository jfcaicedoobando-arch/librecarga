import Decimal from "decimal.js";
import type { FilaRevisionImportacion } from "./revisionImportacion";

// Abarca el rango decimal de los números finitos que lee el importador,
// incluso al sumar valores de distinta magnitud.
const Suma = Decimal.clone({ precision: 660 });

// Las cuentas bancarias usan MXN, USD o EUR, con dos decimales en la revisión habitual.
const DECIMALES_MONEDA = 2;

export function importesRevision(filas: readonly FilaRevisionImportacion[]) {
  let cargos = new Suma(0);
  let abonos = new Suma(0);
  let precisionAdicional = false;
  for (const { movimiento: { cargo, abono, saldo } } of filas) {
    cargos = cargos.plus(cargo);
    abonos = abonos.plus(abono);
    precisionAdicional ||= [cargo, abono, saldo ?? 0].some((monto) => new Suma(monto).dp() > DECIMALES_MONEDA);
  }
  return { cargos, abonos, neto: abonos.minus(cargos), precisionAdicional };
}

export function formatoImporteRevision(monto: number | Decimal | null, moneda: string) {
  if (monto === null) return "—";
  const valor = new Suma(monto);
  const [entero, fraccion] = valor.toFixed(Math.max(DECIMALES_MONEDA, valor.dp())).split(".");
  const agrupado = entero.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return moneda + " " + agrupado + (fraccion ? "." + fraccion : "");
}
