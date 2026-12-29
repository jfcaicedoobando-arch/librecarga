import { parseAsString, useQueryStates } from "nuqs";
import { todayLocalISO } from "@/lib/date/today";
import { useDocumentTitle } from "@/hooks/shared/useDocumentTitle";
import { mesBancarioValido } from "../domain/periodoBancarioUrl";
import { ConciliacionCuenta } from "./_sections/ConciliacionCuenta";

const vistaBancaria = {
  cuenta: parseAsString.withDefault(""),
  mes: parseAsString,
  linea: parseAsString,
  fx: parseAsString,
  alcance: parseAsString,
};

export default function TesoreriaConciliacion() {
  useDocumentTitle("Conciliación bancaria");
  const [{ cuenta, mes, linea }, cambiarVista] = useQueryStates(vistaBancaria);
  const periodo = mesBancarioValido(mes) ?? todayLocalISO().slice(0, 7);

  // Una cuenta distinta inicia una nueva selección, captura y revisión.
  return (
    <ConciliacionCuenta
      key={cuenta}
      cuentaId={cuenta}
      periodo={periodo}
      linea={cuenta && mes === periodo ? linea ?? undefined : undefined}
      cambiarCuenta={(id) => { void cambiarVista({ cuenta: id, linea: null, fx: null }); }}
      cambiarPeriodo={(ym) => { void cambiarVista({ mes: ym, linea: null, alcance: null, fx: null }); }}
      cambiarLinea={(id) => { if (id !== linea) void cambiarVista({ mes: periodo, linea: id || null, fx: null }); }}
    />
  );
}
