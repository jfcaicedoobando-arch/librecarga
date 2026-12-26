/**
 * Datos fiscales leídos del XML del CFDI antes de enviarlo al buzón.
 * Sirven para que el operador confirme que subió la factura correcta.
 */
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { formatCurrency } from "@/lib/formatters/numbers";
import { formatDate } from "@/lib/formatters/dates";
import type { CfdiXmlMeta } from "@/lib/domain/cfdiXmlMeta";

interface Props {
  meta: CfdiXmlMeta;
  metaUtil: boolean;
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="space-y-0.5">
      <p className="text-body-sm text-muted-foreground">{etiqueta}</p>
      <p className="truncate text-body font-medium">{valor}</p>
    </div>
  );
}

export function CfdiMetaPreview({ meta, metaUtil }: Props) {
  if (!metaUtil) {
    return (
      <Alert variant="warning">
        <AlertTriangle className="h-4 w-4" />
        <AlertDescription className="text-body-sm">
          No pudimos leer el UUID ni el RFC del XML. Puedes enviarlo igual: contabilidad lo revisará al capturarlo.
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-3 rounded-md border bg-muted/40 p-3">
      <div className="flex items-center gap-2">
        <CheckCircle2 className="h-4 w-4 text-success" />
        <p className="text-body font-medium">Datos leídos del CFDI</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Dato etiqueta="Folio" valor={meta.folioSerie ?? "Sin folio"} />
        <Dato
          etiqueta="Subtotal (sin IVA)"
          valor={meta.subTotal == null ? "—" : formatCurrency(meta.subTotal, meta.moneda ?? "MXN")}
        />
        <Dato
          etiqueta="Total con impuestos"
          valor={meta.total == null ? "—" : formatCurrency(meta.total, meta.moneda ?? "MXN")}
        />
        <Dato etiqueta="RFC emisor" valor={meta.rfcEmisor ?? "—"} />
        <Dato etiqueta="Fecha" valor={meta.fechaEmision ? formatDate(meta.fechaEmision) : "—"} />
        <p className="sm:col-span-2 truncate text-body-sm text-muted-foreground">UUID: <span className="font-mono">{meta.uuid}</span></p>
      </div>
    </div>
  );
}
