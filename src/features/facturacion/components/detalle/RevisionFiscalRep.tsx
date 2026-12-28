import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrency, formatDate, formatNumber } from "@/lib/formatters";
import type { ComparativoFiscalRep, SoporteRep } from "../../services/sustitucionRep";

const decimal = (valor: number) => formatNumber(valor, { minimumFractionDigits: 2, maximumFractionDigits: 6 });
const etiquetas = new Map([["monto", "importe"], ["tipoCambio", "tipo de cambio"], ["iva", "IVA"], ["totales", "totales"]]);

export function RevisionFiscalRep({ fiscal: f }: { fiscal: ComparativoFiscalRep }) {
  const filas = [
    ["MXN por USD", decimal(f.tipoCambioAnterior), decimal(f.tipoCambio)],
    ["IVA en USD", decimal(f.ivaAnterior), decimal(f.iva)],
    ["Pago en MXN", decimal(f.totalMxnAnterior), decimal(f.totalMxn)],
  ];
  return <section className="space-y-2 rounded-lg border p-3 text-body-sm" aria-label="Comparación fiscal">
    <p className="font-medium">{f.diferencias.length ? "Cambios en " + f.diferencias.map(k => etiquetas.get(k)).join(", ") : "Sin diferencias fiscales"}</p>
    <dl className="grid grid-cols-[1fr_1fr_1fr] gap-2 tabular-nums">
      <dt className="text-muted-foreground">Concepto</dt>
      <dd className="text-right text-muted-foreground">Original</dd>
      <dd className="text-right font-medium">Propuesto</dd>
      {filas.map(([concepto, antes, despues]) => <div key={concepto} className="contents">
        <dt>{concepto}</dt>
        <dd className="break-words text-right">{antes}</dd>
        <dd className="break-words text-right font-medium">{despues}</dd>
      </div>)}
    </dl>
    <p className="break-words text-muted-foreground">Fuente del tipo de cambio · {f.fuente}</p>
    <p>Fecha de pago · {formatDate(f.fecha)} · {f.conciliado ? "Abono conciliado" : "Abono por validar"}</p>
    <p className="border-t pt-2 font-medium">IVA según la factura · {formatCurrency(f.ivaMxn, "MXN")}</p>
    {f.grupos.length ? f.grupos.map(g => <p key={g.factor + g.tasa} className="tabular-nums">
      {g.factor === "Exento" ? "Exento" : "Tasa " + (g.tasa * 100) + "%"} · Base USD {decimal(g.base)} · IVA USD {decimal(g.importe)}
    </p>) : <p>Sin objeto de impuesto</p>}
    <p className="text-muted-foreground">Se conservan el cobro, lo aplicado y el saldo de la factura.</p>
  </section>;
}

export function CapturaTasaRep({ ocupado, revisar, cerrar }: {
  ocupado: boolean; revisar: (s: SoporteRep) => void; cerrar: () => void;
}) {
  const [tasa, cambiarTasa] = useState("");
  const [referencia, cambiarReferencia] = useState("");
  const tipoCambio = Number(tasa);
  const valida = /^\d{1,2}(\.\d{1,6})?$/.test(tasa) && tipoCambio >= 5 && tipoCambio <= 40
    && /^[\p{L}\p{N} ._/#()-]{8,120}$/u.test(referencia.trim());
  return <fieldset className="space-y-3 rounded-lg border p-3 text-body-sm" disabled={ocupado}>
    <legend className="font-medium">Tipo de cambio documentado</legend>
    <label className="block">Pesos por dólar del día de pago
      <Input aria-label="Pesos por dólar del día de pago" inputMode="decimal" placeholder="De 5 a 40, hasta 6 decimales" value={tasa}
        onChange={e => cambiarTasa(e.target.value)} />
    </label>
    <label className="block">Referencia del soporte
      <Input aria-label="Referencia del soporte" placeholder="Folio o referencia del documento" maxLength={120} value={referencia}
        onChange={e => cambiarReferencia(e.target.value)} />
    </label>
    <p className="text-muted-foreground">Usa de 8 a 120 caracteres. Omite datos bancarios y personales. La referencia quedará en el historial de la sustitución.</p>
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" type="button" onClick={cerrar}>Volver</Button>
      <Button type="button" disabled={!valida} onClick={() => revisar({ tipoCambio, referencia: referencia.trim() })}>
        Recalcular propuesta
      </Button>
    </div>
  </fieldset>;
}
