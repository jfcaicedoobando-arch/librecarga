/**
 * Bloques de estado del panel de conciliación (Tesorería).
 *
 * Se separan del panel para bajar su complejidad ciclomática y mantener cada
 * archivo corto: movimiento ya conciliado, movimiento ignorado y la lista de
 * candidatos a conciliar.
 */
import { estadoAuxiliar } from "@/features/tesoreria/domain/conciliacionPago";
import { Eye } from "lucide-react";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Button } from "@/components/ui/button";
import type { Candidato } from "@/features/tesoreria/services/sugerirCandidatos";
import { SectionHeading } from "@/components/shared/SectionHeading";
import type { RefPago, TipoPagoDetalle } from "@/features/tesoreria/domain/pagoDetalle";
import type { MovimientoBBVA } from "@/features/tesoreria/services/conciliacion";
import { EstadoConsultaCandidatos, type EstadoConsultaCandidatosProps } from "./EstadoConsultaCandidatos";
import { PagosMultiples } from "./PagosMultiples";
import { CandidatoConciliacion } from "./CandidatoConciliacion";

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
  vinculado,
}: {
  motivo?: string | null;
  onReactivar: () => void;
  vinculado: boolean;
}) {
  return (
    <>
      <StatusBadge domain="conciliacion" status="Ignorado" />
      <p className="text-body-sm">Ya incluido en el saldo del auxiliar. Revisa el motivo antes de reactivar.</p>
      {motivo ? <p className="text-body-sm text-muted-foreground">Motivo: {motivo}</p> : null}
      {vinculado ? <p role="status">Este apunte tiene relaciones previas. Revisa el detalle antes de reactivarlo.</p> :
        <Button variant="outline" size="sm" onClick={onReactivar} className="w-full">
          Reactivar (volver a Pendiente)
        </Button>}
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
              <CandidatoConciliacion key={JSON.stringify([movimiento?.id, c])}
                movimiento={movimiento} pago={c} ocupado={isPending} conciliar={onConciliar} />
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
  if (movimiento.estado_conciliacion === "Ignorado") return <EstadoIgnorado vinculado={!!refPago}
    motivo={movimiento.motivo_ignorar} onReactivar={onDesconciliar} />;
  return <ListaCandidatos movimiento={movimiento} {...candidatos} />;
}
