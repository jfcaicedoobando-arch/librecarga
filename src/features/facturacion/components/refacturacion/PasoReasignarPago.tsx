/**
 * Paso 5 — Reasignar el pago recibido a la nueva factura y registrar el
 * ordenante real (la empresa desde la que llegó el depósito).
 */
import { CheckCircle2, Info, Wallet } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { formatCurrency, formatFechaEs } from "@/lib/formatters";
import type { PagoRefacturacion } from "@/features/facturacion/domain/refacturacionPasos";
import type { OrdenanteSugerido } from "@/features/facturacion/domain/refacturarWizardDerivados";
import type { FacturaRefacturacionEstado } from "@/features/facturacion/services/refacturacion";

interface Props {
  pagos: PagoRefacturacion[];
  monedaOriginal: string | null | undefined;
  pagoSeleccionadoId: string | null;
  onSeleccionarPago: (id: string) => void;
  facturaNueva: FacturaRefacturacionEstado | null;
  ordenanteNombre: string;
  onOrdenanteNombre: (v: string) => void;
  ordenanteRfc: string;
  onOrdenanteRfc: (v: string) => void;
  yaReasignado: boolean;
  bloqueoOrdenante: string | null;
  ordenanteAuto: OrdenanteSugerido | null;
}

/** Nota que explica de dónde se tomó el ordenante precargado. */
function NotaOrigenOrdenante({ auto }: { auto: OrdenanteSugerido | null }) {
  if (!auto) return null;
  const fuente =
    auto.origen === "factura_nueva"
      ? `la factura viva ${auto.numeroFactura ?? ""}`.trim()
      : "el cliente destino elegido";
  return (
    <p className="md:col-span-2 text-body-sm text-muted-foreground">
      Tomado de {fuente}: <strong>{auto.nombre}</strong>
      {auto.rfc ? <> · <span className="font-mono">{auto.rfc}</span></> : ""}. Edítalo sólo si el depósito llegó de otra empresa.
    </p>
  );
}

export function PasoReasignarPago(props: Props) {
  if (props.yaReasignado) {
    return (
      <FormDialogSection title="Pago reasignado" flat>
        <Alert variant="success" role="status">
          <CheckCircle2 className="h-4 w-4" aria-hidden />
          <AlertDescription>
            Ya se trasladaron los pagos a <strong>{props.facturaNueva?.numero ?? "la nueva factura"}</strong>.
            Al finalizar se verificará la conciliación de los depósitos.
          </AlertDescription>
        </Alert>
      </FormDialogSection>
    );
  }

  return (
    <div className="space-y-5">
      <FormDialogSection
        title="Pago a mover"
        description={props.pagos.length > 1
          ? `Quedan ${props.pagos.length} pagos. Selecciona uno y confirma su ordenante. El caso seguirá abierto hasta resolverlos todos.`
          : "Se trasladará el pago a la nueva factura conservando su vínculo bancario."}
        flat
      >
        {props.pagos.length === 0 && (
          <EmptyStateInline icon={Wallet} message="No hay pagos vivos en la factura original." className="py-4" />
        )}
        <ul className="space-y-2">
          {props.pagos.map((p) => {
            const activo = props.pagoSeleccionadoId === p.id;
            return (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => props.onSeleccionarPago(p.id)}
                  aria-pressed={activo}
                  className={`w-full text-left rounded-md border p-3 transition-colors ${
                    activo ? "border-primary bg-primary/5" : "hover:bg-muted/50"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-body font-medium">
                      {formatCurrency(Number(p.monto), p.moneda)}
                    </span>
                    <Badge variant="outline">{formatFechaEs(p.fecha_pago)}</Badge>
                  </div>
                  <p className="text-body-sm text-muted-foreground">
                    Aplicado a la factura: {props.monedaOriginal
                      ? formatCurrency(Number(p.monto_aplicado_factura ?? 0), props.monedaOriginal)
                      : "Moneda de factura no disponible"}
                    {p.uuid_rep && (p.rep_cancelado_en ? " · REP cancelado" : " · REP por cancelar")}
                  </p>
                </button>
              </li>
            );
          })}
        </ul>
      </FormDialogSection>

      <FormDialogSection
        title="Ordenante real del depósito"
        description="Obligatorio: deja constancia de la empresa desde la que llegó el dinero."
        cols={2}
      >
        <div className="space-y-1">
          <Label className="text-label" htmlFor="refact-ordenante">Empresa que pagó</Label>
          <Input
            id="refact-ordenante"
            value={props.ordenanteNombre}
            onChange={(e) => props.onOrdenanteNombre(e.target.value)}
            placeholder="Razón social del ordenante"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-label" htmlFor="refact-ordenante-rfc">RFC del ordenante</Label>
          <Input
            id="refact-ordenante-rfc"
            spellCheck={false}
            className="font-mono"
            value={props.ordenanteRfc}
            onChange={(e) => props.onOrdenanteRfc(e.target.value.toUpperCase())}
            placeholder="XAXX010101000"
          />
        </div>
        <NotaOrigenOrdenante auto={props.ordenanteAuto} />
        {props.bloqueoOrdenante && (
          <p className="md:col-span-2 text-body-sm text-destructive" role="alert">
            {props.bloqueoOrdenante}
          </p>
        )}
      </FormDialogSection>

      <Alert variant="info" role="status">
        <Info className="h-4 w-4" aria-hidden />
        <AlertDescription className="text-body-sm">
          Destino: <strong className="font-mono">{props.facturaNueva?.numero ?? "—"}</strong>. Se valida que la moneda
          coincida y que el pago no exceda el saldo de la nueva factura.
        </AlertDescription>
      </Alert>
    </div>
  );
}
