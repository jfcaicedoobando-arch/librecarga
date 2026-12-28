/**
 * Bloques de estado del panel de conciliación (Tesorería).
 *
 * Se separan del panel para bajar su complejidad ciclomática y mantener cada
 * archivo corto: movimiento ya conciliado, movimiento ignorado y la lista de
 * candidatos a conciliar.
 */
import { estadoAuxiliar } from "@/features/tesoreria/domain/conciliacionPago";
import { Eye } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDate, formatNumber } from "@/lib/formatters";
import type { Candidato } from "@/features/tesoreria/services/sugerirCandidatos";
import { SectionHeading } from "@/components/shared/SectionHeading";
import type { RefPago, TipoPagoDetalle } from "@/features/tesoreria/domain/pagoDetalle";
import type { MovimientoBBVA } from "@/features/tesoreria/services/conciliacion";
import { EstadoConsultaCandidatos, type EstadoConsultaCandidatosProps } from "./EstadoConsultaCandidatos";
import { PagosMultiples } from "./PagosMultiples";
import { evidenciaConciliacion } from "../domain/evidenciaConciliacion";

function Comparacion({ mov, pago }: { mov: MovimientoBBVA; pago: Candidato }) {
  const { referencia, nombre } = evidenciaConciliacion(mov, pago);
  return <p className="text-body-sm">
    {referencia} · {nombre ? "Tercero en concepto" : "Tercero sin confirmar"} · {pago.moneda}
    {pago.factura && " · " + pago.factura}
  </p>;
}

export function EstadoConciliado({
  origen, hash,
  tienePago,
  tipo,
  motivo,
  onVerPago,
  onDesconciliar,
}: {
  origen?: string | null;
  hash?: string | null;
  tienePago: boolean;
  tipo?: TipoPagoDetalle;
  motivo?: string | null;
  onVerPago: () => void;
  onDesconciliar: () => void;
}) {
  const revisar = tipo === "lote_cobro" && motivo?.includes("revisar lote:");
  return (
    <>
      <StatusBadge domain="conciliacion" status={estadoAuxiliar({ estado_conciliacion: "Conciliado", origen, hash_dedupe: hash })} />
      {revisar && (
        <p role="alert" className="text-body-sm font-medium">
          Revisa este lote. Se anuló una aplicación y el depósito conserva su importe completo. Abre el detalle antes de vincularlo al PDF.
        </p>
      )}
      {tienePago ? (
        <Button variant="outline" size="sm" onClick={onVerPago} className="w-full">
          <Eye className="h-4 w-4 mr-2" />
          {tipo === "traspaso" ? "Ver detalle del traspaso" : "Ver detalle del pago"}
        </Button>
      ) : (
        <p className="text-body-sm text-muted-foreground">
          Este registro no conserva un vínculo con el pago.
        </p>
      )}
      {tipo === "traspaso" ? <p className="text-body-sm text-muted-foreground">
        Movimiento de un traspaso entre cuentas propias. La salida, entrada y comisión se consultan en su detalle.
      </p> : <Button variant="outline" size="sm" disabled={revisar} onClick={onDesconciliar} className="w-full">
        Desconciliar
      </Button>}
      {tipo !== "traspaso" && <p className="text-body-sm text-muted-foreground">Desconciliar sólo retira el vínculo bancario. Conserva el pago y sus aplicaciones a facturas; no devuelve dinero ni anula el pago.</p>}
    </>
  );
}

export function EstadoIgnorado({
  motivo,
  onReactivar,
}: {
  motivo?: string | null;
  onReactivar: () => void;
}) {
  return (
    <>
      <StatusBadge domain="conciliacion" status="Ignorado" />
      {motivo ? <p className="text-body-sm text-muted-foreground">Motivo: {motivo}</p> : null}
      <Button variant="outline" size="sm" onClick={onReactivar} className="w-full">
        Reactivar (volver a Pendiente)
      </Button>
    </>
  );
}

interface ListaCandidatosProps extends EstadoConsultaCandidatosProps {
  cargoDirecto?: boolean;
  movimiento?: MovimientoBBVA;
  candidatos: readonly Candidato[];
  /** MNY-P2.6: `true` = la búsqueda quedó recortada, puede haber más pagos. */
  truncado?: boolean;
  isPending: boolean;
  onConciliar: (tipo: "cxc" | "cxp", pagoId: string) => void;
  onIgnorar: () => void;
  eliminar?: React.ReactNode;
}

function sinPagos(truncado: boolean, cargoDirecto?: boolean) {
  if (truncado) return "La búsqueda se detuvo antes de revisar todos los pagos: puede haber coincidencias que no se alcanzaron a leer. Acota la fecha o busca el pago desde CxC/CxP.";
  if (cargoDirecto) return "Sin pagos compatibles. Puedes volver al cargo directo.";
  return "No encontramos pagos compatibles de forma individual. Si la transferencia cubre varias facturas, busca pagos múltiples. Revisa en Cobranza o Compras si el pago ya está registrado y comprueba su moneda, fecha e importe.";
}

export function ListaCandidatos({
  movimiento, candidatos, truncado = false,
  hasData, isLoading, isFetching, isError, onRetry,
  isPending,
  onConciliar,
  onIgnorar, eliminar, cargoDirecto,
}: ListaCandidatosProps) {
  const mostrarDatos = hasData && !isLoading;
  const finalizada = mostrarDatos && !isError && !isFetching;
  const multiples = movimiento && finalizada && (
    <PagosMultiples
      key={JSON.stringify([movimiento.organization_id, movimiento.id, movimiento.cuenta_bancaria_id,
        movimiento.estado_conciliacion, movimiento.fecha, movimiento.referencia, movimiento.cargo, movimiento.abono])}
      movimiento={movimiento}
    />
  );
  return (
    <>
      <div className="space-y-2">
        <SectionHeading as="h3" variant="overline" className="mb-2">
          Pagos compatibles (±5 días)
        </SectionHeading>
        <EstadoConsultaCandidatos {...{ hasData, isLoading, isFetching, isError, onRetry }} />
        {finalizada && candidatos.length === 0 ? (
          <p className="text-body-sm text-muted-foreground">{sinPagos(truncado, cargoDirecto)}</p>
        ) : null}
        {mostrarDatos && truncado && candidatos.length > 0 ? (
          <p className="text-body-sm text-muted-foreground mb-2">
            Lista recortada: pueden existir más coincidencias además de las mostradas.
          </p>
        ) : null}
        {mostrarDatos && candidatos.length > 0 ? (
          <ul className="space-y-2">
            {candidatos.map((c) => (
              <li key={`${c.tipo}-${c.pago_id}`} className="border rounded p-2 text-body-sm space-y-1">
                <div className="flex justify-between">
                  <span className="font-medium">{c.contraparte}</span>
                  <Badge variant="outline" className="text-label">{c.tipo.toUpperCase()}</Badge>
                </div>
                <div className="text-muted-foreground">
                  {formatDate(c.fecha)} · Ref {c.referencia || "—"}
                </div>
                {movimiento && <Comparacion mov={movimiento} pago={c} />}
                <div className="flex justify-between items-center">
                  <span className="tabular-nums font-medium">
                    {formatCurrency(c.monto, c.moneda)}
                  </span>
                  <Button size="sm" onClick={() => onConciliar(c.tipo, c.pago_id)} disabled={isPending}>
                    Conciliar
                  </Button>
                </div>
                <div className="text-label tabular-nums text-muted-foreground">
                  Δ monto {formatNumber(c.delta_monto, { decimals: 2 })} · Δ días {c.delta_dias}
                </div>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {!cargoDirecto && multiples}
      <details className="space-y-2 border-t pt-2">
        <summary className="cursor-pointer py-2 text-body-sm font-medium">Otras acciones</summary>
        {cargoDirecto && multiples}
        <p className="text-body-sm text-muted-foreground">
          Ignorar puede excluir este movimiento de los envíos a LibrePaq. Conserva los cargos respaldados por el PDF.
        </p>
        <Button variant="outline" size="sm" onClick={onIgnorar} className="w-full">Ignorar movimiento</Button>
        {eliminar}
      </details>
    </>
  );
}

interface EstadoPanelProps extends ListaCandidatosProps {
  movimiento: MovimientoBBVA;
  refPago: RefPago | null;
  onVerPago: () => void;
  onDesconciliar: () => void;
}

export function EstadoPanelConciliacion({ movimiento, refPago, onVerPago, onDesconciliar, ...candidatos }: EstadoPanelProps) {
  if (movimiento.estado_conciliacion === "Conciliado") return <EstadoConciliado
    origen={movimiento.origen} hash={movimiento.hash_dedupe} motivo={movimiento.motivo_ignorar} tienePago={!!refPago} tipo={refPago?.tipo} onVerPago={onVerPago} onDesconciliar={onDesconciliar} />;
  if (movimiento.estado_conciliacion === "Ignorado") return <EstadoIgnorado motivo={movimiento.motivo_ignorar} onReactivar={onDesconciliar} />;
  return <ListaCandidatos movimiento={movimiento} {...candidatos} />;
}
