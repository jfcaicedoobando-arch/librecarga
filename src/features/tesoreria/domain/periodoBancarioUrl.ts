import { calendarMonthBoundsIso } from "@/lib/date/dateOnly";
import { formatDate } from "@/lib/formatters";
import { rangoMes, type RangoFechas } from "./estadoCuenta";

export function mesBancarioValido(mes: string | null | undefined): string | null {
  if (!mes || mes < "1900-01" || mes > "2100-12") return null;
  return calendarMonthBoundsIso(mes) ? mes : null;
}

function fechaAuxiliar(valor: string | null, alternativa: string): string {
  // Una fecha explícitamente vacía mantiene la consulta pausada.
  if (valor === "") return valor;
  if (!valor || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return alternativa;
  const mes = mesBancarioValido(valor.slice(0, 7));
  const limites = mes ? calendarMonthBoundsIso(mes) : null;
  return limites && valor >= limites.start && valor <= limites.end ? valor : alternativa;
}

export function rangoAuxiliarUrl(params: URLSearchParams): RangoFechas {
  const mes = mesBancarioValido(params.get("mes"));
  const limites = mes ? calendarMonthBoundsIso(mes) : null;
  const base = limites ? { desde: limites.start, hasta: limites.end } : rangoMes();
  return {
    desde: fechaAuxiliar(params.get("desde"), base.desde),
    hasta: fechaAuxiliar(params.get("hasta"), base.hasta),
  };
}

export function nombreMesBancario(mes: string | null | undefined): string | null {
  const valido = mesBancarioValido(mes);
  return valido ? formatDate(`${valido}-01`, "MMMM 'de' yyyy") : null;
}
