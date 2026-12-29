import { useLayoutEffect } from "react";
import { bancoPdf, periodoPdf, terminacionPdf, type CuentaPdf } from "../domain/estadoPdf";
import type { EstadoPdf } from "../services/estadoPdf";

export type CierrePdf = { fecha: string; saldo: number; lineas?: number };
export type AvisoCierre = { onCierre?: (cierre: CierrePdf | undefined) => void };

export function saldoVerificado(lista: EstadoPdf[], cuenta: CuentaPdf, mes: string) {
  const { from, to } = periodoPdf(mes);
  const vigentes = lista.filter(e => e.status !== "withdrawn");
  if (vigentes.length !== 1) return;
  const [pdf] = vigentes;
  const l = pdf.lectura;
  if (pdf.status !== "verified" || pdf.currency !== cuenta.moneda || pdf.from !== from || pdf.to !== to) return;
  if (l?.status !== "verified" || l.from !== from || l.to !== to || l.currency !== cuenta.moneda) return;
  if (!l.bank || l.bank !== bancoPdf(cuenta.banco) || l.accountLast4 !== terminacionPdf(cuenta)) return;
  return l.closing ?? undefined;
}

// Solo la lista autorizada y montada puede aportar el cierre. Al cambiar de cuenta,
// mes o permisos, quitar la cifra anterior antes de mostrar el siguiente resumen.
export function useCierrePdf(
  { onCierre, cuenta, mes }: AvisoCierre & { cuenta: CuentaPdf; mes: string },
  lista: EstadoPdf[], actualizando: boolean, ocupado: boolean,
) {
  const saldo = actualizando || ocupado ? undefined : saldoVerificado(lista, cuenta, mes);
  const lineas = lista.find(e => e.status === "verified")?.lectura?.lines.length;
  useLayoutEffect(() => {
    if (saldo === undefined || !onCierre) return;
    onCierre({ fecha: periodoPdf(mes).to, saldo, lineas });
    return () => onCierre(undefined);
  }, [mes, onCierre, saldo, lineas]);
}
