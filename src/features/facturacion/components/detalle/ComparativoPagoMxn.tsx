import { formatCurrency, formatNumber } from "@/lib/formatters";
import type { ComparativoMxn, VistaRep } from "../../services/sustitucionRep";

const decimal = (n: number) => formatNumber(n, { minimumFractionDigits: 2, maximumFractionDigits: 6 });
const revisar = "Por verificar";

function Columna({ titulo, monto, iva, cp, equivalencia, ivaUsd }: {
  titulo: string; monto: string; iva: string; cp: string | null; equivalencia?: number; ivaUsd?: number;
}) {
  return <div className="min-w-0 space-y-1 py-2 tabular-nums md:pr-3">
    <h4 className="font-medium">{titulo}</h4>
    <p className="text-section font-semibold">{monto}</p>
    <p>IVA · {iva}</p>
    {ivaUsd != null && <p>IVA aplicado · USD {decimal(ivaUsd)}</p>}
    {equivalencia != null && <p>USD por MXN · {equivalencia}</p>}
    <p>CP emisor · {cp ?? revisar}</p>
  </div>;
}

function Fuentes({ factura, cpOriginal, cpVigente, original, estimacion }: ComparativoMxn) {
  return <>
    <p>Los códigos postales de la factura y del REP original provienen de sus XML. El CP de la propuesta
      {" "}{cpVigente ? "viene del perfil vigente del emisor en Facturapi." : "está pendiente de verificación en Facturapi."}
      {" "}El XML timbrado confirma el CP y el IVA definitivos.</p>
    {(!factura || !factura.cp) && <p className="font-medium">Revisa el XML de la factura, el emisor y los impuestos con Contabilidad.</p>}
    {!cpOriginal && <p className="font-medium">Revisa el CP de expedición del REP original.</p>}
    {!cpVigente && <p className="font-medium">Verifica el RFC, régimen y domicilio del emisor antes de autorizar.</p>}
    {(!original || !estimacion) && <p className="font-medium">Pide a Contabilidad el desglose del IVA de esta parcialidad antes de autorizar.</p>}
  </>;
}

export function ComparativoPagoMxn({ datos, vista }: { datos: ComparativoMxn; vista: VistaRep }) {
  const { factura, cpOriginal, cpVigente, original, estimacion } = datos;
  return <section aria-label="Comparación de factura en dólares y pago en pesos" className="space-y-2 text-body-sm sm:col-span-2">
    <div className="grid divide-y md:grid-cols-3 md:gap-3 md:divide-x md:divide-y-0">
      <Columna titulo="Factura completa" monto={factura ? formatCurrency(factura.total, "USD") : revisar}
        iva={factura ? formatCurrency(factura.iva, "USD") : revisar} cp={factura?.cp ?? null} />
      <Columna titulo="REP original" monto={formatCurrency(vista.anterior, "MXN")} cp={cpOriginal}
        iva={original ? formatCurrency(original.ivaMxn, "MXN") : revisar}
        equivalencia={original?.equivalencia} ivaUsd={original?.ivaUsd} />
      <Columna titulo="Propuesta según el cobro" monto={formatCurrency(vista.recibido, "MXN")} cp={cpVigente}
        iva={estimacion ? formatCurrency(estimacion.ivaMxn, "MXN") + " estimado" : revisar}
        equivalencia={vista.equivalencia} ivaUsd={estimacion?.ivaUsd} />
    </div>
    {estimacion && <div className="space-y-1">
      <p className="font-medium">Cómo se redondea el IVA de este pago</p>
      <p>Se conserva la base del REP original de USD {decimal(estimacion.base)}. El IVA al {estimacion.tasa * 100}% es USD {decimal(estimacion.ivaUsd)}.
        {" "}Al dividir entre {vista.equivalencia} USD por peso resulta aproximadamente MXN {estimacion.antes}.
        {" "}A centavos son <strong>{formatCurrency(estimacion.ivaMxn, "MXN")}</strong>.</p>
    </div>}
    <Fuentes {...datos} />
  </section>;
}
