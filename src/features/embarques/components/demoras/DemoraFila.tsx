import { Link } from "react-router";
import { ShieldCheck, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDate } from "@/lib/formatters";
import type { DemoraBandeja } from "../../domain/demorasBandeja";

const ESTADO = {
  pendiente: { label: "Pendiente", variant: "warning" },
  autorizada: { label: "Autorizada", variant: "success" },
  rechazada: { label: "Rechazada", variant: "destructive" },
} as const;

interface Props {
  demora: DemoraBandeja; mostrarEmbarque: boolean; puedeDecidir: boolean; busy: boolean;
  onAutorizar: (d: DemoraBandeja) => void; onRechazar: (d: DemoraBandeja) => void;
}

export function DemoraFila({ demora: d, mostrarEmbarque, puedeDecidir, busy, onAutorizar, onRechazar }: Props) {
  const e = ESTADO[d.estado];
  return <li className="flex flex-wrap items-center gap-2 border-b py-2 last:border-0">
    <Badge variant={e.variant} size="xs">{e.label}</Badge>
    <Badge variant="outline" size="xs">{d.tipo === "costo" ? "Costo" : "Venta"}</Badge>
    {mostrarEmbarque && <Link to={`/embarques/${d.embarqueId}`} className="font-mono font-medium text-primary hover:underline">{d.expediente}</Link>}
    <span>{d.descripcion}</span>
    <span className="tabular-nums font-medium">{formatCurrency(d.monto, d.moneda)}</span>
    {d.fecha && <span className="text-label text-muted-foreground">{formatDate(d.fecha)}</span>}
    {puedeDecidir && d.estado === "pendiente" && <span className="ml-auto flex gap-2">
      <Button size="sm" variant="outline" className="min-h-11 sm:min-h-9" disabled={busy} onClick={() => onAutorizar(d)}>
        <ShieldCheck className="mr-2 size-4" /> Autorizar
      </Button>
      <Button size="sm" variant="ghost"
        className="min-h-11 sm:min-h-9 text-destructive hover:text-destructive hover:bg-destructive/10"
        disabled={busy} onClick={() => onRechazar(d)}>
        <XCircle className="mr-2 size-4" /> Rechazar
      </Button>
    </span>}
  </li>;
}
