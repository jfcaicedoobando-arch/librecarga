/**
 * useTcDofPorFecha — obtiene el TC DOF Banxico vigente para una fecha objetivo.
 *
 * La fecha de emisión se envía sin restar días. La publicación informada
 * corresponde exclusivamente al USD y puede faltar en las capturas manuales.
 *
 * v13.219.0 — auto-fill del TC en captura/edición de facturas de proveedor.
 */
import { useEffect, useRef } from "react";
import { addDaysIso } from "@/lib/date/dateOnly";
import type { FacturaFormValues } from "@/features/cxp/types";
import { useMutation } from "@tanstack/react-query";

import { fetchExchangeRates } from "@/features/catalogos/services";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { todayLocalISO } from "@/lib/date/today";
import { formatFechaDia } from "@/lib/formatters";

export type MonedaTc = "USD" | "EUR";

export interface TcDofResult {
  tipoCambio: number;
  moneda: MonedaTc;
  fechaAplicada?: string;
  fechaConsultada: string;
  fuente?: string;
}

export interface TcDofArgs {
  moneda: MonedaTc;
  fecha: string; // YYYY-MM-DD (fecha de emisión de la factura)
  silent?: boolean; // si true, no muestra toast de éxito
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isFechaEmisionValida(fecha: string): boolean {
  if (!ISO_RE.test(fecha) || addDaysIso(fecha, 0) !== fecha) return false;
  const hoy = todayLocalISO();
  if (fecha > hoy) return false; // no consultamos fechas futuras
  return true;
}

/**
 * Ola C · UI-04: se eliminó el formateador local (colisionaba de nombre con el
 * de `@/lib/formatters`). Este wrapper sólo añade la validación ISO estricta
 * que los mensajes del hook necesitan (cadena vacía si no es `YYYY-MM-DD`).
 */
export function formatFechaIsoEstricta(iso?: string): string {
  if (!iso || !ISO_RE.test(iso)) return "";
  return formatFechaDia(iso, "");
}

/**
 * Devuelve una mutación que consulta el TC DOF Banxico para la fecha dada y
 * lo entrega vía `onTc` (callback controlado por el hook consumidor).
 */
export function useTcDofPorFecha(
  onTc: (r: TcDofResult) => void,
  captura: Pick<FacturaFormValues, "moneda" | "emision" | "tc"> | null,
  facturaId?: string,
) {
  // Al editar la fecha o la tasa puede seguir en vuelo una petición anterior.
  const vigente = useRef({ captura, facturaId });
  useEffect(() => { vigente.current = { captura, facturaId }; }, [captura, facturaId]);
  return useMutation({
    onMutate: () => vigente.current,
    mutationFn: async ({ moneda, fecha }: TcDofArgs): Promise<TcDofResult> => {
      if (!isFechaEmisionValida(fecha)) {
        throw new Error("Fecha de emisión inválida o futura");
      }
      const rates = await fetchExchangeRates(fecha);
      // EC-10: si la edge no respondió, `fetchExchangeRates` devuelve el
      // respaldo operativo (17.25/18.5, NO fiscal). Aplicarlo como "TC DOF"
      // a una factura de proveedor valúa la deuda con un número estimado y
      // el toast de éxito lo haría pasar por oficial → se rechaza y el
      // usuario captura el TC manualmente.
      if (rates.esFallback || (moneda === "EUR" && rates.eurEsFallback)) {
        throw new Error(
          "Tipo de cambio de respaldo: Banxico no está disponible. Captura el TC manualmente o reintenta más tarde.",
        );
      }
      const tipoCambio = moneda === "USD" ? rates.usdMxn : rates.eurMxn;
      if (!tipoCambio || tipoCambio <= 0) {
        throw new Error(`Banxico no devolvió TC para ${moneda} en ${fecha}`);
      }
      return {
        tipoCambio,
        moneda,
        fechaAplicada: moneda === "USD" ? rates.fechaAplicada : undefined,
        fuente: rates.fuente,
        fechaConsultada: fecha,
      };
    },
    onSuccess: (r, args, inicio) => {
      const actual = vigente.current;
      if (actual.facturaId !== inicio?.facturaId || actual.captura?.tc !== inicio?.captura?.tc
        || actual.captura?.moneda !== r.moneda || actual.captura.emision !== r.fechaConsultada) return;
      onTc(r);
      if (!args.silent) {
        notifySuccess(undefined, {
          title: `TC ${r.moneda}: ${r.tipoCambio}`,
          description: r.fechaAplicada
            ? `Emisión ${formatFechaIsoEstricta(args.fecha)}. Publicación DOF del ${formatFechaIsoEstricta(r.fechaAplicada)}.`
            : r.fuente === "manual" ? `Captura manual del catálogo para ${formatFechaIsoEstricta(args.fecha)}.`
            : `Consulta para emisión ${formatFechaIsoEstricta(args.fecha)}.`,
        });
      }
    },
    onError: (err) =>
      notifyError(undefined, {
        title: "No se pudo obtener TC DOF",
        error: err,
        method: "FEATURES_CXP_HOOKS_USETCDOFPORFECHA_1",
      }),
  });
}
