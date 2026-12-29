import { useState } from "react";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { sumarMontos } from "@/lib/financial/financialUtils";
import type { VistaRep } from "../../services/sustitucionRep";
import { RevisionFiscalRep } from "./RevisionFiscalRep";
import { ComparativoPagoMxn } from "./ComparativoPagoMxn";
import { SeguimientoFiscal } from "./FuenteFiscal";
import { instruccionRep } from "./avisosSustitucionRep";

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

function IdentificadorRep({ tipo, uuid, folio }: { tipo: "original" | "sustituto"; uuid: string; folio?: string | null }) {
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
      <Button type="button" variant="outline" size="sm" onClick={copiar}>
        <Copy aria-hidden />Copiar {tipo}
      </Button>
    </dt>
    <dd>
      <span className="block select-all text-balance wrap-anywhere font-mono">{uuid}</span>
      <span role="status" className="block text-muted-foreground">{aviso}</span>
    </dd>
  </div>;
}

export function ComparacionRep({ v }: { v: VistaRep }) {
  return <div className="space-y-2">
    <p role="status" className="border-l-2 border-primary pl-3 text-body-sm">
      {instruccionRep(v)}
      {v.fase === "emitiendo" && v.pendiente && <strong className="mt-1 block">{v.pendiente}</strong>}
    </p>
    {v.fiscal && <RevisionFiscalRep fiscal={v.fiscal} />}
    <ComparacionImportes v={v} />
    <p className="text-body-sm">{formatDate(v.fecha)} · Parcialidad {v.parcialidad} · Aplicado {formatCurrency(v.aplicado, v.divisa)}
      {" · "}Saldo {formatCurrency(v.saldo, v.divisa)}</p>
    {!v.comparativoMxn && <p className="text-body-sm">Equivalencia {v.equivalencia} {v.divisa} por {v.moneda}</p>}
    <SeguimientoFiscal vista={v} />
  </div>;
}

export function IdentificadoresRep({ v, folio, nuevo }: { v: VistaRep; folio: string; nuevo?: string | null }) {
  return <dl className="lc-section grid gap-2 text-body-sm">
    {!v.sustituto && <div><dt className="text-muted-foreground">UUID de la factura</dt><dd className="select-all text-balance wrap-anywhere font-mono">{v.factura}</dd></div>}
    <IdentificadorRep key={v.original} tipo="original" uuid={v.original} folio={folio} />
    {v.sustituto && <IdentificadorRep key={v.sustituto} tipo="sustituto" uuid={v.sustituto} folio={nuevo} />}
  </dl>;
}
