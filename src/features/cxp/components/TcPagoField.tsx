/**
 * Campo "Tipo de cambio" del pago a proveedor (v13.446.0).
 * Se precarga con el DOF de la fecha de pago y queda editable; si el usuario
 * lo modifica, se ofrece el DOF como sugerencia aplicable con un botón.
 */
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDate } from "@/lib/formatters";
import {
  ayudaTcContraMxn,
  etiquetaTcContraMxn,
  TC_PLACEHOLDER_MXN,
} from "@/lib/financial/tcPar";

interface Props {
  tc: string;
  setTc: (v: string) => void;
  tcDof?: {
    usdMxn: number;
    /** Paridad del par real de la operación (USD o EUR contra MXN). */
    aplicable?: number | null;
    monedaAplicable?: string;
    fecha: string;
    exacto: boolean;
  } | null;
  cargandoTcDof?: boolean;
  aplicarTcDof?: () => void;
  /** Moneda extranjera del pago o de la factura, para rotular el par. */
  moneda?: string | null;
}

export function TcPagoField({ tc, setTc, tcDof, cargandoTcDof, aplicarTcDof, moneda }: Props) {
  // MNY-NEW-09: se muestra y compara la paridad del par real, no siempre USD.
  const tcSugerido = tcDof ? tcDof.aplicable ?? tcDof.usdMxn : null;
  const coincide = tcSugerido != null && Number(tc) === tcSugerido;
  const etiqueta = etiquetaTcContraMxn(moneda);
  const ayuda = ayudaTcContraMxn(moneda);

  return (
    <div className="space-y-1">
      <Label htmlFor="tc-pago">{etiqueta}</Label>
      <Input
        id="tc-pago"
        name="tipoCambio"
        type="number"
        step="0.0001"
        inputMode="decimal"
        placeholder={TC_PLACEHOLDER_MXN}
        className="text-right tabular-nums"
        aria-label={etiqueta}
        value={tc}
        onChange={(e) => setTc(e.target.value)}
      />
      {ayuda && <p className="text-label text-muted-foreground">{ayuda}</p>}
      {cargandoTcDof && !tcDof && (
        <p className="text-label text-muted-foreground">Consultando DOF…</p>
      )}
      {tcDof && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-label text-muted-foreground">
            DOF del {formatDate(tcDof.fecha)}
            {tcDof.monedaAplicable ? ` (${tcDof.monedaAplicable}/MXN)` : ""}:{" "}
            {tcSugerido ?? "sin publicar"}
            {tcDof.exacto ? "" : " (último publicado)"}
          </p>
          {!coincide && tcSugerido != null && aplicarTcDof && (
            <Button type="button" variant="link" size="sm" className="h-auto p-0 text-label" onClick={aplicarTcDof}>
              Usar DOF
            </Button>
          )}
        </div>
      )}
      {!tcDof && !cargandoTcDof && (
        <p className="text-label text-muted-foreground">
          Sin publicación DOF disponible: se usa el tipo de cambio de la factura.
        </p>
      )}
    </div>
  );
}
