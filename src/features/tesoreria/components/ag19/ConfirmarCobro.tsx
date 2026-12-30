import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatFechaHoraTexto } from "@/lib/formatters";
import type { PropuestaAg19 } from "@/services/ag19";
import type { ConfirmacionAg19 } from "../../hooks/useCobroAg19";
import { centavos } from "../../domain/evidencia";
import { formatoImporteRevision } from "../../domain/import/importesRevision";

const monto = (valor: number) => formatoImporteRevision(valor, "USD");

function CompararFactura({ f }: { f: PropuestaAg19["facturas"][number] }) {
  const migrado = f.totalMigrado;
  const diferencia = migrado === null ? null : centavos(f.total) - centavos(migrado);
  const faltaIva = diferencia && centavos(f.iva) === diferencia && f.subtotal === migrado;
  return <li className="space-y-1 border-t pt-2">
    <div className="flex flex-wrap justify-between gap-x-2 font-medium">
      <span>Factura {f.folio}</span><span>{monto(f.total)}</span>
    </div>
    {migrado === null ? <p>Se recuperará la ficha histórica con el UUID original.</p> :
      <p>LibreCarga {monto(migrado)} · {diferencia ? "Diferencia " + monto(diferencia / 100) + (faltaIva ? " de IVA" : "") : "Coincide con el XML"}</p>}
    <details>
      <summary className="cursor-pointer py-1">Ver original</summary>
      <p>Subtotal {monto(f.subtotal)} · IVA {monto(f.iva)}</p>
      <p className="font-mono">{f.uuid}</p>
    </details>
    {f.bloqueo && <p className="text-destructive">{f.bloqueo}</p>}
  </li>;
}

export function CompararCobro({ p }: { p: PropuestaAg19 }) {
  const total = p.facturas.reduce((s, f) => s + centavos(f.total), 0);
  const final = (Math.round(p.saldo * 100) + Math.round(p.efecto * 100)) / 100;
  return <div className="lc-comparison space-y-2 tabular-nums">
    <p className="font-medium">{p.nombreCliente ?? "Reactivación de apunte"} · {monto(p.importe)}</p>
    {p.modo === "ignorado" && <div className="space-y-1 rounded-md bg-muted p-3">
      <p>Concepto original · {p.conceptoIgnorado || "Sin concepto"}</p>
      <p>Motivo anterior · {p.motivoIgnorar || "Sin motivo registrado"}</p>
    </div>}
    <p>{p.motivo}</p>
    {p.tipoCambio && <p>Tipo de cambio del cobro · {p.tipoCambio} MXN por USD</p>}
    {p.facturas.length > 0 && <>
      <ul className="space-y-2">{p.facturas.map(f => <CompararFactura key={f.uuid} f={f} />)}</ul>
      <p>Total de XML {monto(total / 100)} · Diferencia con el banco {monto((centavos(p.importe) - total) / 100)}</p>
      <p>Se conservan las ventas y ajustes de origen. Se documenta la aplicación histórica sin generar otra deuda ni timbrar.</p>
    </>}
    {p.movimiento && <>
      <p>Referencia del banco · {p.referencia || "Sin referencia"}</p>
      <p>Referencia del auxiliar · {p.referenciaMovimiento || "Sin referencia"}</p>
      {p.referencia !== p.referenciaMovimiento && <p className="font-medium">Referencias distintas. Comprueba el ordenante y la finalidad en el aviso.</p>}
    </>}
    <p>Saldo al 31 de agosto · {monto(p.saldo)} → <strong>{monto(final)}</strong></p>
    <p>{p.efecto === 0 ? "Ya incluido en el saldo. Se reutiliza el apunte sin aumentar el auxiliar." :
      "Una sola entrada de " + monto(p.efecto) + " en el auxiliar."}</p>
  </div>;
}

type Props = {
  propuesta: PropuestaAg19;
  confirmar: (datos: ConfirmacionAg19) => Promise<void>;
  editar: (sucia: boolean) => void;
};

function useVencida(vence: string) {
  const [vencida, fijar] = useState(() => !(Date.parse(vence) > Date.now()));
  useEffect(() => {
    const plazo = Date.parse(vence) - Date.now();
    if (!(plazo > 0)) return;
    const timer = window.setTimeout(() => fijar(true), plazo);
    return () => clearTimeout(timer);
  }, [vence]);
  return vencida;
}

function constanciaInvalida(pdf: File) {
  return pdf.type !== "application/pdf" || pdf.size === 0 || pdf.size > 4 * 1024 * 1024;
}

export function ConfirmarCobro({ propuesta: p, confirmar, editar }: Props) {
  const id = useId();
  const [ordenante, indicar] = useState(false);
  const [fiscal, comprobar] = useState(false);
  const [pdf, elegir] = useState<File>();
  const vencida = useVencida(p.vence);
  const historico = p.modo === "historico";
  const invalido = !!pdf && constanciaInvalida(pdf);
  const listo = !!pdf && !invalido && ordenante && (!historico || fiscal);
  if (vencida) return <p role="alert">La propuesta venció. Revisa el estado actual y prepara otra.</p>;
  if (p.bloqueo || p.facturas.some(f => !!f.bloqueo)) return <p role="alert">{p.bloqueo || "Revisa las facturas antes de confirmar."}</p>;
  return <>
    <p>Vence el {formatFechaHoraTexto(p.vence)}.</p>
    <div>
      <Label htmlFor={id + "pdf"}>Aviso del ordenante y desglose · PDF hasta 4 MB</Label>
      <Input id={id + "pdf"} type="file" accept="application/pdf" aria-invalid={invalido}
        onChange={e => { elegir(e.target.files?.[0]); editar(true); indicar(false); comprobar(false); }} />
      {invalido && <p role="alert">Elige un PDF con contenido de hasta 4 MB.</p>}
    </div>
    <div className="flex items-start gap-2">
      <Checkbox id={id + "ordenante"} checked={ordenante} onCheckedChange={v => { editar(true); indicar(v === true); }} />
      <Label htmlFor={id + "ordenante"} className="font-normal leading-snug">
        Verifiqué el ordenante, la finalidad, las referencias y el desglose del aviso. Revisé la apertura y descarté una aplicación previa.
      </Label>
    </div>
    {historico && <div className="flex items-start gap-2">
      <Checkbox id={id + "fiscal"} checked={fiscal} onCheckedChange={v => { editar(true); comprobar(v === true); }} />
      <Label htmlFor={id + "fiscal"} className="font-normal leading-snug">
        Comprobé identidad y vigencia ante el SAT. Revisé todas las páginas del SAT o ERP anterior desde la emisión hasta hoy, sin cancelaciones, sustituciones, REP, notas de crédito ni otros cobros.
      </Label>
    </div>}
    <Button type="button" className="h-auto min-h-11 max-w-full whitespace-normal" disabled={!listo}
      onClick={() => { if (listo && pdf) void confirmar({ pdf, ordenante, fiscal }); }}>
      {historico ? "Autorizar cobro histórico" : "Reactivar y vincular apunte"}
    </Button>
  </>;
}
