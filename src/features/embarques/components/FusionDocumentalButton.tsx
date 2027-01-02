import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { translateLcCode } from "@/lib/errors/lcCodes";
import { queryKeys } from "@/lib/query";
import {
  consolidarFusionDocumental,
  previsualizarFusionDocumental,
  type VistaDocumental,
} from "../services/consolidacion";

function mensajeError(error: unknown) {
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
    const detalle = translateLcCode(error.message);
    if (detalle) return detalle;
  }
  const code = error && typeof error === "object" && "code" in error ? error.code : null;
  if (code === "40001" || code === "23514" || code === "55P03") return "La revisión cambió. Vuelve a comparar los expedientes.";
  if (code === "42501") return "Esta fusión requiere un administrador de la organización activa.";
  return "No se pudo confirmar la operación. Vuelve a comparar los expedientes para verificar el resultado.";
}

export function FusionDocumentalButton({ org, id }: { org: string; id: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [destino, setDestino] = useState("");
  const [motivo, setMotivo] = useState("");
  const [vista, setVista] = useState<VistaDocumental | null>(null);
  const [mensaje, setMensaje] = useState("");
  const [pendiente, setPendiente] = useState(false);

  function limpiarRevision() {
    setVista(null);
    setMensaje("");
  }

  function abrirDialogo(next: boolean) {
    setOpen(next);
    if (!next) {
      setDestino("");
      setMotivo("");
      limpiarRevision();
    }
  }

  async function comparar() {
    const scope = captureAuthDataScope();
    if (pendiente || scope.organizationId !== org || !destino.trim()) return;
    limpiarRevision();
    setPendiente(true);
    try {
      const previa = await previsualizarFusionDocumental(org, id, destino);
      scope.assertCurrent();
      setVista(previa);
      if (!previa) setMensaje("Escribe el folio de otro expediente de esta organización.");
    } catch (error) {
      if (scope.isCurrent()) setMensaje(mensajeError(error));
    } finally {
      setPendiente(false);
    }
  }

  const valido = !!vista?.apto && !!vista.revision && !vista.consolidado &&
    motivo.trim().length >= 25 && motivo.trim().length <= 400;

  async function fusionar() {
    const scope = captureAuthDataScope();
    if (pendiente || !valido || !vista || scope.organizationId !== org) return;
    setPendiente(true);
    try {
      await consolidarFusionDocumental(org, vista, motivo.trim());
      scope.assertCurrent();
      abrirDialogo(false);
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.embarques.all }),
        qc.invalidateQueries({ queryKey: queryKeys.embarques.singleRoot }),
        qc.invalidateQueries({ queryKey: queryKeys.operaciones.stats(org) }),
        qc.invalidateQueries({ queryKey: queryKeys.profit.all }),
      ]);
    } catch (error) {
      if (scope.isCurrent()) {
        setVista(null);
        setMensaje(mensajeError(error));
      }
    } finally {
      setPendiente(false);
    }
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => abrirDialogo(true)}>Fusionar duplicado documental</Button>
      <ConfirmActionDialog
        open={open}
        onOpenChange={abrirDialogo}
        title="Fusionar duplicado documental"
        description="El expediente de esta pantalla quedará como antecedente histórico. El expediente que elijas seguirá representando la operación en los reportes."
        size="md"
        confirmLabel="Confirmar fusión documental"
        isPending={pendiente}
        confirmDisabled={!valido}
        onConfirm={fusionar}
      >
        <div className="space-y-2">
          <Label htmlFor="fusion-folio-destino">Folio del expediente que se conserva</Label>
          <div className="flex flex-wrap gap-2">
            <Input id="fusion-folio-destino" className="flex-1"
              value={destino} maxLength={80} disabled={pendiente}
              onChange={(event) => { setDestino(event.target.value); limpiarRevision(); }} />
            <Button type="button" variant="outline" disabled={pendiente || !destino.trim()}
              onClick={() => void comparar()}>Comparar expedientes</Button>
          </div>
        </div>
        {mensaje && <Alert variant="warning"><AlertDescription>{mensaje}</AlertDescription></Alert>}
        {vista && (
          <div aria-live="polite" className="space-y-3 text-body">
            <dl className="grid grid-cols-2 gap-2">
              <dt>Duplicado</dt><dd>{vista.origen.folio} · {vista.origen.master}</dd>
              <dt>Se conserva</dt><dd>{vista.destino.folio} · {vista.destino.master}</dd>
              <dt>House y contenedor</dt><dd>{vista.house} · {vista.contenedor}</dd>
              <dt>Factura conservada</dt><dd>{vista.factura ?? "Sin factura"}{vista.importe === null ? "" : ` · ${vista.moneda} ${vista.importe}`}</dd>
            </dl>
            {vista.bloqueos.length > 0 && (
              <ul className="list-disc space-y-1 pl-5" role="alert">{vista.bloqueos.map((bloqueo) => <li key={bloqueo}>{bloqueo}</li>)}</ul>
            )}
            {vista.consolidado && <p>La fusión de estos expedientes ya está registrada.</p>}
            {vista.apto && !vista.consolidado && (
              <div className="space-y-2">
                {vista.costosOrigen.length > 0 && (
                  <>
                    <p>Costos del duplicado que quedarán como antecedente</p>
                    <ul className="list-disc pl-5">
                      {vista.costosOrigen.map(({ concepto, proveedor, moneda, monto }, index) => (
                        <li key={index}>{concepto} · {proveedor} · {moneda} {monto}</li>
                      ))}
                    </ul>
                  </>
                )}
                <Label htmlFor="fusion-motivo">Motivo y evidencia de la duplicidad</Label>
                <p id="fusion-motivo-ayuda" className="text-body-sm text-muted-foreground">
                  Incluye los dos números de Master si difieren. Usa entre 25 y 400 caracteres.
                </p>
                <Textarea id="fusion-motivo" aria-describedby="fusion-motivo-ayuda" rows={3} maxLength={400}
                  disabled={pendiente} value={motivo}
                  onChange={(event) => setMotivo(event.target.value)} />
              </div>
            )}
          </div>
        )}
      </ConfirmActionDialog>
    </>
  );
}
