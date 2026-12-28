import { normalizarBusqueda } from "@/lib/text/normalizarBusqueda";
import { centavos, libre, type Apunte } from "./evidencia";

export function importeInvalido(m: Apunte, valor: string | undefined) {
  return !!valor && (!/^\d+(?:\.\d{1,2})?$/.test(valor) || centavos(+valor) > libre(m));
}

/** El importe se busca con o sin separador de miles. Las referencias conservan sus puntos y ceros. */
export function coincideBusquedaBancaria(
  busqueda: string, importe: number, ...textos: (string | null | undefined)[]
) {
  const consulta = normalizarBusqueda(busqueda);
  if (!consulta) return true;
  const texto = normalizarBusqueda(textos.join(" "));
  const monto = importe.toFixed(2);
  return consulta.split(/\s+/).every((parte) => {
    if (texto.includes(parte)) return true;
    const numero = parte.replace(/[$,]/g, "");
    return !!numero && monto.includes(numero);
  });
}
