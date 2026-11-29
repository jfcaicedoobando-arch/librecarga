/** Modales de confirmación de timbrado REP (individual y lote) con AmbienteBadge. */
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { AmbienteBadge } from "@/features/facturacion/components/AmbienteBadge";
import { DialogConfirmarTimbradoRapido } from "@/features/facturacion/components/DialogConfirmarTimbradoRapido";
import type { AmbienteEmision } from "@/features/facturacion/hooks/useAmbienteEmision";
import type { FilaRepPendiente } from "@/features/facturacion/hooks/useBandejas";

interface Props {
  ambiente?: AmbienteEmision;
  pagoPorConfirmar: FilaRepPendiente | null;
  onCerrarPago: () => void;
  onConfirmarPago: (pago: FilaRepPendiente) => Promise<void>;
  lotePorConfirmar: ReadonlySet<string> | null;
  fueraDePagina: number;
  enProceso: boolean;
  confirmDisabled: boolean;
  onCerrarLote: () => void;
  onConfirmarLote: (ids: ReadonlySet<string>) => Promise<void>;
}

export function RepConfirmacionDialogs({
  ambiente, pagoPorConfirmar, onCerrarPago, onConfirmarPago,
  lotePorConfirmar, fueraDePagina, enProceso, confirmDisabled, onCerrarLote, onConfirmarLote,
}: Props) {
  return (
    <>
      <DialogConfirmarTimbradoRapido
        open={Boolean(pagoPorConfirmar)}
        onOpenChange={(open) => { if (!open && !enProceso) onCerrarPago(); }}
        titulo={`Confirmar timbrado de REP · ${pagoPorConfirmar?.factura_numero ?? ""}`}
        ambiente={ambiente}
        cliente={pagoPorConfirmar?.cliente_nombre ?? "Cliente no disponible"}
        total={Number(pagoPorConfirmar?.monto ?? 0)}
        moneda={pagoPorConfirmar?.moneda ?? "MXN"}
        confirmLabel="Timbrar REP"
        isPending={enProceso}
        onConfirm={async () => { if (pagoPorConfirmar) await onConfirmarPago(pagoPorConfirmar); }}
      />
      {lotePorConfirmar && (
        <ConfirmActionDialog
          open
          onOpenChange={(open) => { if (!open && !enProceso) onCerrarLote(); }}
          title="Confirmar timbrado de REP"
          description={
            <>
              {`El lote contiene ${lotePorConfirmar.size} REP.${fueraDePagina > 0 ? ` ${fueraDePagina} fuera de esta página.` : ""}`}{" "}
              El timbrado ante el SAT es irreversible.
            </>
          }
          confirmLabel="Timbrar lote"
          isPending={enProceso}
          confirmDisabled={confirmDisabled}
          onConfirm={() => onConfirmarLote(lotePorConfirmar)}
        >
          <div className="flex items-center justify-between text-body-sm">
            <span className="text-muted-foreground">Ambiente de emisión</span>
            <AmbienteBadge ambiente={ambiente} size="sm" />
          </div>
        </ConfirmActionDialog>
      )}
    </>
  );
}
