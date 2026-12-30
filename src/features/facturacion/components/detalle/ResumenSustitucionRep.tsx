import { useState, type ReactNode } from "react";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { sumarMontos } from "@/lib/financial/financialUtils";
import type { VistaRep } from "../../services/sustitucionRep";
import { RevisionFiscalRep } from "./RevisionFiscalRep";
import { ComparativoPagoMxn } from "./ComparativoPagoMxn";
import { instruccionRep } from "./avisosSustitucionRep";
import { DescargasRep } from "./DescargasRep";

function ComparacionImportes({ v }: { v: VistaRep }) {
  const diferencia = sumarMontos([v.recibido, -v.anterior]);
  const sentido = diferencia === 0 ? "Los importes coinciden."
    : diferencia < 0 ? "El cobro es menor que el REP." : "El cobro es mayor que el REP.";
  return <div className="lc-section grid gap-2 tabular-nums wrap-anywhere sm:grid-cols-2">
    {v.comparativoMxn ? <ComparativoPagoMxn datos={v.comparativoMxn} vista={v} /> : <>
      <div><p className="text-label text-muted-foreground">REP original</p>
        <strong>{formatCurrency(v.anterior, v.moneda)}</strong></div>
      <div><p className="text-label text-muted-foreground">Cobro recibido</p>
        <strong>{formatCurrency(v.recibido, v.moneda)}</strong></div>
    </>}
    <div className="border-t pt-2 sm:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span className="text-body-sm font-medium">Cobro − REP original</span>
        <strong className="text-section">{formatCurrency(diferencia, v.moneda)}</strong>
      </div>
      <p className="text-body-sm">{sentido}</p>
    </div>
  </div>;
}

function IdentificadorRep({ pagoId, tipo, uuid, folio }: {
  pagoId: string; tipo: "original" | "sustituto"; uuid: string; folio?: string | null;
}) {
  const [aviso, mostrar] = useState("");
  async function copiar() {
    try {
      await navigator.clipboard.writeText(uuid);
      mostrar("UUID " + tipo + " copiado");
    } catch {
      mostrar("Selecciona el UUID " + tipo + " y cópialo manualmente.");
    }
  }
  return <div>
    <dt className="flex flex-wrap items-center justify-between gap-1">
      <span className="text-muted-foreground wrap-anywhere">UUID {tipo}{folio && " · " + folio}</span>
      <span className="inline-flex flex-wrap gap-1.5">
        <DescargasRep pagoId={pagoId} uuid={uuid} tipo={tipo} folio={folio} />
        <Button type="button" variant="outline" size="sm" onClick={copiar}>
          <Copy aria-hidden />Copiar {tipo}
        </Button>
      </span>
    </dt>
    <dd>
      <span className="block select-all text-balance wrap-anywhere font-mono">{uuid}</span>
      <span aria-live="polite" className="block text-muted-foreground">{aviso}</span>
    </dd>
  </div>;
}

export function ComparacionRep({ v, children }: { v: VistaRep; children: ReactNode }) {
  const seguimiento = ["cancelando", "finalizada", "rechazada"].includes(v.fase);
  const comparacion = <>
    {v.fiscal && <RevisionFiscalRep fiscal={v.fiscal} timbrado={!!v.sustituto} />}
    <ComparacionImportes v={v} />
    <p className="text-body-sm">{formatDate(v.fecha)} · Parcialidad {v.parcialidad} · Aplicado {formatCurrency(v.aplicado, v.divisa)}
      {" · "}Saldo {formatCurrency(v.saldo, v.divisa)}</p>
    {!v.comparativoMxn && <p className="text-body-sm">Equivalencia {v.equivalencia} {v.divisa} por {v.moneda}</p>}
  </>;
  return <div className="space-y-2">
    <p role="status" className="border-l-2 border-primary pl-3 text-body-sm">
      {instruccionRep(v)}
      {v.fase === "emitiendo" && v.pendiente && <strong className="mt-1 block">{v.pendiente}</strong>}
    </p>
    {seguimiento ? <>{children}
      <details className="space-y-2">
        <summary className="min-h-11 cursor-pointer rounded-sm py-2 text-body-sm font-medium focus-visible:ring-2 focus-visible:ring-ring">
          Comparar importes del original y el sustituto
        </summary>
        {comparacion}
      </details>
    </> : <>{comparacion}{children}</>}
  </div>;
}

export function IdentificadoresRep({ pagoId, v, folio, nuevo }: { pagoId: string; v: VistaRep; folio: string; nuevo?: string | null }) {
  return <dl className="lc-section grid gap-2 text-body-sm">
    {!v.sustituto && <div><dt className="text-muted-foreground">UUID de la factura</dt><dd className="select-all text-balance wrap-anywhere font-mono">{v.factura}</dd></div>}
    <IdentificadorRep key={v.original} pagoId={pagoId} tipo="original" uuid={v.original} folio={folio} />
    {v.sustituto && <IdentificadorRep key={v.sustituto} pagoId={pagoId} tipo="sustituto" uuid={v.sustituto} folio={nuevo} />}
  </dl>;
}
