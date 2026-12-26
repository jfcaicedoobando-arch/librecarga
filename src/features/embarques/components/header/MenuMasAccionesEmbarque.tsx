/**
 * Menú "Más acciones" del encabezado de Embarque (compartir tracking,
 * duplicar, cancelar, eliminar).
 *
 * Extraído de `EmbarqueDetalleHeaderActions.tsx` para respetar el límite de
 * 200 líneas por archivo y la complejidad máxima del componente raíz.
 */
import { useState } from "react";
import { Trash2, Share2, Copy, MoreHorizontal, Ban, Link2Off } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** Lint (complejidad): menú "Más acciones" extraído del componente raíz. */
export function MenuMasAccionesEmbarque(props: {
  trackingPending: boolean;
  tieneLinkActivo: boolean;
  puedeCancelar: boolean;
  puedeEliminar: boolean;
  esTerminal: boolean;
  canEliminarEmbarque: boolean;
  onCompartirTracking: () => void;
  onRevocarTracking: () => void;
  onAbrirDuplicar: () => void;
  onAbrirEliminar: () => void;
  onPedirCancelar: () => void;
}) {
  const {
    trackingPending, tieneLinkActivo, puedeCancelar, puedeEliminar, esTerminal, canEliminarEmbarque,
    onCompartirTracking, onRevocarTracking, onAbrirDuplicar, onAbrirEliminar, onPedirCancelar,
  } = props;
  const [confirmRevocar, setConfirmRevocar] = useState(false);
  return (
        <>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" aria-label="Más acciones" className="min-h-11 min-w-11 p-0 md:h-9 md:w-9 md:min-h-0 md:min-w-0">
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-[min(24rem,calc(100vw-2rem))]">
            <DropdownMenuItem
              onSelect={onCompartirTracking}
              disabled={trackingPending}
              className="group items-start"
            >
              <Share2 className="size-4 mr-2 mt-0.5 shrink-0" />
              <span>
                <span className="block">Copiar enlace público de seguimiento</span>
                <span className="block text-body-sm text-muted-foreground group-focus:text-accent-foreground group-data-[highlighted]:text-accent-foreground">
                  Quien tenga el enlace podrá ver estado, ruta, fechas, historial y avance documental.
                  No incluye archivos ni notas internas. Sólo se copia; tú decides a quién enviarlo.
                </span>
              </span>
            </DropdownMenuItem>
            {tieneLinkActivo && (
              <DropdownMenuItem
                onSelect={(e) => {
                  e.preventDefault();
                  setConfirmRevocar(true);
                }}
                disabled={trackingPending}
                className="group items-start"
              >
                <Link2Off className="size-4 mr-2 mt-0.5 shrink-0" />
                <span>
                  <span className="block">Revocar este enlace</span>
                  <span className="block text-body-sm text-muted-foreground group-focus:text-accent-foreground group-data-[highlighted]:text-accent-foreground">El enlace vigente dejará de abrir este seguimiento.</span>
                </span>
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              onSelect={(e) => {
                e.preventDefault();
                onAbrirDuplicar();
              }}
            >
              <Copy className="size-4 mr-2" /> Duplicar embarque
            </DropdownMenuItem>
            {puedeCancelar && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={(e) => {
                    e.preventDefault();
                    onPedirCancelar();
                  }}
                  className="text-warning focus:text-warning focus:bg-warning/10"
                >
                  <Ban className="size-4 mr-2" /> Cancelar embarque
                </DropdownMenuItem>
              </>
            )}
            {puedeEliminar && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={(e) => {
                    e.preventDefault();
                    onAbrirEliminar();
                  }}
                  className="text-destructive focus:text-destructive focus:bg-destructive/10"
                >
                  <Trash2 className="size-4 mr-2" /> Eliminar
                </DropdownMenuItem>
              </>
            )}
            {!esTerminal && !puedeEliminar && canEliminarEmbarque && (
              <div className="px-2 py-1.5 text-label text-muted-foreground">
                Eliminar deshabilitado: hay CxC/CxP pendientes.
              </div>
            )}
            {esTerminal && canEliminarEmbarque && (
              <div className="px-2 py-1.5 text-label text-muted-foreground">
                Eliminar no disponible: el embarque está Cerrado o Cancelado.
              </div>
            )}
            {!canEliminarEmbarque && (
              <div className="px-2 py-1.5 text-label text-muted-foreground">
                Tu rol no permite eliminar embarques.
              </div>
            )}

          </DropdownMenuContent>
        </DropdownMenu>
        <ConfirmActionDialog
          open={confirmRevocar}
          onOpenChange={(open) => { if (!open && !trackingPending) setConfirmRevocar(false); }}
          variant="destructive"
          title="Revocar enlace público de seguimiento"
          description="El enlace vigente dejará de abrir el seguimiento para quienes ya lo tengan. Podrás generar uno nuevo después si lo necesitas."
          confirmLabel="Revocar enlace"
          isPending={trackingPending}
          onConfirm={async () => {
            await onRevocarTracking();
            setConfirmRevocar(false);
          }}
        />
        </>
  );
}

