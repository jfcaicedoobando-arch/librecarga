import { useId, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { useSeguimientoAuditoria } from "../hooks/useSeguimientoAuditoria";
import { estadoSeguimientoAuditoria, type EstadoSeguimientoAuditoria } from "../services/seguimientoAuditoria";

const etiquetas: Record<EstadoSeguimientoAuditoria, string> = {
  pendiente: "Pendiente de revisión",
  revisado: "Revisado",
  retenido_legal: "Retenido por asunto legal",
};

export function SeguimientoAuditoria({ embarque }: { embarque: string }) {
  const { query, guardarSeguimiento, vigente } = useSeguimientoAuditoria(embarque);
  const [abierto, setAbierto] = useState(false);
  const [seleccion, setSeleccion] = useState<EstadoSeguimientoAuditoria>("pendiente");
  const [revision, setRevision] = useState<string | null>(null);
  const [motivo, setMotivo] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [guardando, setGuardando] = useState(false);
  const idEstado = useId();
  const idMotivo = useId();
  const datos = query.data;
  const valido = motivo.trim().length >= 5 && motivo.trim().length <= 400 && !mensaje;

  async function guardar() {
    if (!valido || guardando || !datos || !vigente()) return;
    setGuardando(true);
    try {
      await guardarSeguimiento({ estado: seleccion, motivo: motivo.trim(), revision });
      setAbierto(false);
    } catch (error) {
      if (!vigente()) return;
      const code = error && typeof error === "object" && "code" in error ? error.code : null;
      setMensaje(code === "40001"
        ? "Alguien actualizó el seguimiento. Vuelve a abrirlo para revisar el estado vigente."
        : "No se pudo guardar el seguimiento. Consulta el estado vigente antes de intentar guardarlo otra vez.");
      await query.refetch();
    } finally {
      setGuardando(false);
    }
  }

  if (query.isError && !datos) {
    return <Alert variant="warning"><AlertDescription>
      No se pudo consultar el seguimiento de auditoría.
      <Button type="button" variant="link" onClick={() => void query.refetch()}>Volver a consultar</Button>
    </AlertDescription></Alert>;
  }
  if (!datos) return null;

  return (
    <>
      <Alert variant={datos.estado === "retenido_legal" ? "warning" : "info"}>
        <AlertTitle>Seguimiento de auditoría</AlertTitle>
        <AlertDescription className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p>{etiquetas[datos.estado]}</p>
            {datos.motivo && <p className="whitespace-pre-wrap break-words">{datos.motivo}</p>}
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => {
            setSeleccion(datos.estado);
            setRevision(datos.revision);
            setMensaje("");
            setMotivo("");
            setAbierto(true);
          }}>Actualizar seguimiento</Button>
        </AlertDescription>
      </Alert>
      <ConfirmActionDialog open={abierto} onOpenChange={setAbierto} title="Actualizar seguimiento de auditoría"
        description="La retención legal bloquea el cierre, la cancelación, la baja y la fusión del expediente."
        confirmLabel="Guardar seguimiento" confirmDisabled={!valido} isPending={guardando}
        onConfirm={guardar}>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor={idEstado}>Estado</Label>
            <select id={idEstado} value={seleccion} disabled={guardando}
              className="w-full rounded-md border border-input bg-background px-3 py-2"
              onChange={event => setSeleccion(estadoSeguimientoAuditoria.parse(event.target.value))}>
              {estadoSeguimientoAuditoria.options.map(value => <option key={value} value={value}>{etiquetas[value]}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor={idMotivo}>Motivo del cambio</Label>
            <Textarea id={idMotivo} value={motivo} maxLength={400} disabled={guardando}
              onChange={event => setMotivo(event.target.value)} />
          </div>
          {mensaje && <p role="alert" className="text-body text-destructive">{mensaje}</p>}
        </div>
      </ConfirmActionDialog>
    </>
  );
}
