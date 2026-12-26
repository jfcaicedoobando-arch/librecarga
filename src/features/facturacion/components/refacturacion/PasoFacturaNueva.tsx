/**
 * Paso 3 — Crear (y timbrar) la nueva factura al cliente destino.
 * El borrador se genera con la RPC `duplicar_factura_para_refacturacion`.
 */
import { ArrowUpRight, CheckCircle2, Copy, Info } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { bloqueoFacturaNueva, type EstadoFacturaNueva } from "@/features/facturacion/domain/refacturacionNuevaVigencia";
import { facturaNuevaLista } from "@/features/facturacion/domain/refacturacionPasos";
import type { FacturaRefacturacionEstado } from "@/features/facturacion/services/refacturacion";
import type { ConsistenciaRefacturacion } from "@/features/facturacion/services/refacturacionConsistencia";
import { ComparativoConsistencia } from "./ComparativoConsistencia";

interface Props {
  facturaNueva: FacturaRefacturacionEstado | null;
  estadoFacturaNueva: EstadoFacturaNueva;
  clienteDestinoNombre: string;
  duplicando: boolean;
  consultando: boolean;
  onDuplicar: () => void;
  onIrABorrador: (facturaId: string) => void;
  onRefrescar: () => void;
  consistencia: ConsistenciaRefacturacion | null;
  consistenciaCargando: boolean;
  puedeOperar?: boolean;
}

export function PasoFacturaNueva(props: Props) {
  const nueva = props.facturaNueva;
  const vigente = props.estadoFacturaNueva === "vigente";
  const lista = vigente && facturaNuevaLista(nueva);
  const bloqueo = bloqueoFacturaNueva(props.estadoFacturaNueva);

  return (
    <FormDialogSection
      title="Nueva factura para el receptor correcto"
      description="Se copian conceptos y vínculos del embarque; los datos fiscales se toman del cliente destino."
      flat
    >
      {props.estadoFacturaNueva === "sin_referencia" && (
        <div className="space-y-3">
          <p className="text-body">
            Se creará un borrador a nombre de <strong>{props.clienteDestinoNombre}</strong> con
            los conceptos de la factura original. Con ISR automático, el cálculo usa los datos fiscales del receptor elegido.
          </p>
          <Button
            onClick={props.onDuplicar}
            loading={props.duplicando}
            disabled={props.puedeOperar === false}
          >
            <Copy className="h-4 w-4 mr-1" /> Crear borrador
          </Button>
        </div>
      )}

      {bloqueo && (
        <Alert variant="destructive">
          <AlertDescription>{bloqueo}</AlertDescription>
        </Alert>
      )}
      {!nueva && props.estadoFacturaNueva !== "sin_referencia" && (
        <Button variant="outline" onClick={props.onRefrescar} loading={props.consultando}>
          Actualizar estado
        </Button>
      )}
      {nueva && (
        <div className="space-y-3">
          <ReferenciaHistorica nueva={nueva} lista={lista} />

          {lista ? (
            <Alert variant="success" role="status">
              <CheckCircle2 className="h-4 w-4" aria-hidden />
              <AlertDescription>La nueva factura está timbrada. Puedes continuar.</AlertDescription>
            </Alert>
          ) : vigente ? (
            <Alert variant="warning" role="status">
              <Info className="h-4 w-4" aria-hidden />
              <AlertDescription>
                Abre el borrador, revisa los datos fiscales y tímbralo. Al volver, este
                asistente retoma en este mismo paso.
              </AlertDescription>
            </Alert>
          ) : null}

          {props.consistencia && <ComparativoConsistencia data={props.consistencia} />}
          {!props.consistencia && props.consistenciaCargando && (
            <p className="text-body-sm text-muted-foreground">Validando consistencia fiscal…</p>
          )}

          <div className="flex flex-wrap gap-2">
            {vigente && <Button variant="secondary" onClick={() => props.onIrABorrador(nueva.id)}>
              <ArrowUpRight className="h-4 w-4 mr-1" />
              {lista ? "Ver la nueva factura" : "Abrir y timbrar"}
            </Button>}
            <Button variant="outline" onClick={props.onRefrescar} loading={props.consultando}>
              Actualizar estado
            </Button>
          </div>
        </div>
      )}
    </FormDialogSection>
  );
}

function ReferenciaHistorica({ nueva, lista }: { nueva: FacturaRefacturacionEstado; lista: boolean }) {
  return (
          <div className="rounded-md border p-3 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-body font-medium font-mono">{nueva.numero}</p>
              <Badge variant={lista ? "secondary" : "outline"}>
                {lista ? "Timbrada" : nueva.estado}
              </Badge>
            </div>
            <p className="text-body-sm text-muted-foreground">
              {nueva.cliente_nombre ?? "—"}
              {nueva.rfc_cliente ? <> · <span className="font-mono">{nueva.rfc_cliente}</span></> : ""}
            </p>
            {nueva.uuid_fiscal && (
              <p className="text-body-sm text-muted-foreground break-all">
                UUID <span className="font-mono">{nueva.uuid_fiscal}</span>
              </p>
            )}
          </div>
  );
}
