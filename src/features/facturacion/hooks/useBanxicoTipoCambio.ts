/**
 * La fecha de aplicación es la de emisión. La edge resuelve la publicación
 * anterior para USD. Las estimaciones operativas nunca se aplican al CFDI.
 */

import { useEffect, useRef } from "react";
import { formatDate } from "@/lib/formatters/dates";
import { useMutation } from "@tanstack/react-query";

import { fetchExchangeRates } from "@/features/catalogos/services";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";

export interface BanxicoTcResult {
  tipoCambio: number;
  moneda: string;
  fecha: string;
  fuente?: string;
  publicacion?: string;
}

/**
 * Devuelve una mutación que consulta el TC DOF de Banxico y ejecuta `onTC`
 * con el valor. El formulario consumidor decide cuándo persistirlo.
 *
 * La fecha es obligatoria para evitar sustituirla por el día de hoy.
 */
export function useBanxicoTipoCambio(
  moneda: string,
  onTC: (tc: number | null) => void,
  fechaEmision: string,
) {
  const captura = useRef({ moneda, fechaEmision });
  useEffect(() => { captura.current = { moneda, fechaEmision }; }, [moneda, fechaEmision]);
  return useMutation({
    mutationFn: async (): Promise<BanxicoTcResult> => {
      const rates = await fetchExchangeRates(fechaEmision);
      // FIX-10: el fallback jamás se usa en flujos fiscales; forzar reintento.
      if (rates.esFallback || (moneda === "EUR" && rates.eurEsFallback)) {
        throw new Error(
          "LC_TC_DOF_NO_DISPONIBLE: No hay una tasa verificada para esta fecha. Intenta más tarde.",
        );
      }
      const tipoCambio =
        moneda === "USD" ? rates.usdMxn :
        moneda === "EUR" ? rates.eurMxn : 1;
      if (!tipoCambio || tipoCambio <= 0) {
        throw new Error(`Banxico no devolvió TC para ${moneda}`);
      }
      return {
        tipoCambio, moneda, fecha: fechaEmision, fuente: rates.fuente,
        publicacion: moneda === "USD" ? rates.fechaAplicada : undefined,
      };
    },
    onSuccess: (d) => {
      if (d.moneda !== captura.current.moneda || d.fecha !== captura.current.fechaEmision) return;
      const origen = d.publicacion ? ` Publicación DOF del ${formatDate(d.publicacion)}.`
        : d.fuente === "manual" ? " Captura manual del catálogo." : "";
      onTC(d.tipoCambio);
      notifySuccess(undefined, {
        title: `Tipo de cambio consultado: ${d.tipoCambio} ${d.moneda}/MXN`,
        description: `Se completó el campo para emisión del ${formatDate(d.fecha)}.${origen} Revisa la factura.`,
      });
    },
    onError: (err) =>
      notifyError(undefined, { title: "No se pudo obtener TC DOF", error: err, method: "BANXICO_TC" }),
  });
}
