/**
 * Botón "Generar carta encomienda" del encabezado de embarque (importación
 * marítima). Si faltan datos, lista cuáles y en qué pestaña se capturan.
 */
import { FileSignature } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  NAVIERA_CARTA_LABEL,
  aplicaCartaEncomienda,
  mensajeFaltantesCarta,
} from "@/features/embarques/domain/cartaEncomienda";
import { labelExpediente } from "@/lib/domain/labelExpediente";
import type { EmbarqueRow } from "@/features/embarques/hooks";
import { useGenerarCartaEncomienda } from "@/features/embarques/hooks/useGenerarCartaEncomienda";

type EmbarqueCarta = Pick<EmbarqueRow, "id" | "expediente" | "estado" | "modo" | "tipo">;

export function CartaEncomiendaButton({ embarque }: { embarque: EmbarqueCarta }) {
  const { generar, generando, pendientes, cerrarPendientes } = useGenerarCartaEncomienda(
    embarque.id,
    labelExpediente(embarque.expediente, embarque.id, embarque.estado),
  );
  if (!aplicaCartaEncomienda(embarque.modo, embarque.tipo)) return null;
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => void generar()} disabled={generando} loading={generando}>
        <FileSignature className="h-4 w-4 mr-1" /> Generar carta encomienda
      </Button>
      <AlertDialog open={!!pendientes} onOpenChange={(abierto) => { if (!abierto) cerrarPendientes(); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Faltan datos para la carta encomienda{pendientes ? ` de ${NAVIERA_CARTA_LABEL[pendientes.naviera]}` : ""}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendientes ? mensajeFaltantesCarta(pendientes.naviera, pendientes.faltantes) : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {pendientes && (
            <ul className="list-disc space-y-1 pl-5 text-body-sm">
              {pendientes.faltantes.map((f) => (
                <li key={f.campo}>
                  {f.campo} <span className="text-muted-foreground">· pestaña {f.pestana}</span>
                </li>
              ))}
            </ul>
          )}
          <AlertDialogFooter>
            <AlertDialogAction>Entendido</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
