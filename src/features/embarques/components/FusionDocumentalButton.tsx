import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { translateLcCode } from "@/lib/errors/lcCodes";
import { queryKeys } from "@/lib/query";
import { notifySuccess } from "@/lib/ui/appFeedback";
import { costosElegidos } from "./_sections/asignacionCostosFusion";
import { VistaPreviaFusion } from "./VistaPreviaFusion";
import {
  consolidarFusionComplementaria,
  consolidarFusionDocumental,
  previsualizarFusionComplementaria,
  previsualizarFusionDocumental,
  type AsignacionCosto,
  type VistaComplementaria,
  type VistaDocumental,
} from "../services/consolidacion";

type Modalidad = "documental" | "complementaria";
type Revision = { vista: VistaDocumental | VistaComplementaria; vigente: () => boolean };

function puedeConfirmar(revision: Revision | null, costos: AsignacionCosto[] | null, motivo: string) {
  const vista = revision?.vista;
  return revision?.vigente() === true && !!vista?.apto && !!vista.revision && !vista.consolidado &&
    (vista.modalidad !== "complementaria" || !!costos) &&
    motivo.trim().length >= 25 && motivo.trim().length <= 400;
}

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
  const [modalidad, setModalidad] = useState<Modalidad>("documental");
  const [destino, setDestino] = useState("");
  const [motivo, setMotivo] = useState("");
  const [revision, setRevision] = useState<Revision | null>(null);
  const [seleccion, setSeleccion] = useState<Record<string, string>>({});
  const [mensaje, setMensaje] = useState("");
  const [pendiente, setPendiente] = useState(false);
  const vista = revision?.vista;
  const costos = vista?.modalidad === "complementaria" ? costosElegidos(vista, seleccion) : null;

  function limpiarRevision() {
    setRevision(null);
    setSeleccion({});
    setMensaje("");
  }

  function invalidarConfirmacion() {
    setRevision(actual => actual && { ...actual, vista: { ...actual.vista, apto: false, revision: null } });
    setMensaje("");
  }

  function abrirDialogo(next: boolean) {
    setOpen(next);
    if (!next) {
      setDestino("");
      setMotivo("");
      setModalidad("documental");
      limpiarRevision();
    }
  }

  async function comparar(asignaciones?: AsignacionCosto[]) {
    const scope = captureAuthDataScope();
    if (pendiente || scope.organizationId !== org || !destino.trim() ||
        (asignaciones && !revision?.vigente())) return;
    if (!asignaciones) limpiarRevision();
    else invalidarConfirmacion();
    setPendiente(true);
    try {
      const previa = modalidad === "complementaria"
        ? await previsualizarFusionComplementaria(org, id, destino, asignaciones ?? [])
        : await previsualizarFusionDocumental(org, id, destino);
      scope.assertCurrent();
      setRevision(previa && { vista: previa, vigente: scope.isCurrent });
      if (!previa) setMensaje("Escribe el folio de otro expediente de esta organización.");
    } catch (error) {
      if (scope.isCurrent()) setMensaje(mensajeError(error));
    } finally {
      setPendiente(false);
    }
  }

  function cambiarAsignacion(origen: string, destinoCosto: string) {
    setSeleccion(actual => ({ ...actual, [origen]: destinoCosto }));
    invalidarConfirmacion();
  }

  const valido = puedeConfirmar(revision, costos, motivo);

  async function fusionar() {
    const scope = captureAuthDataScope();
    if (pendiente || !valido || !vista || scope.organizationId !== org) return;
    if (!revision?.vigente()) {
      limpiarRevision();
      setMensaje("Cambió la sesión activa. Vuelve a revisar los expedientes.");
      return;
    }
    setPendiente(true);
    try {
      const acuse = vista.modalidad === "complementaria"
        ? await consolidarFusionComplementaria(org, vista, motivo.trim())
        : await consolidarFusionDocumental(org, vista, motivo.trim());
      scope.assertCurrent();
      if (acuse.modalidad === "complementaria") {
        notifySuccess(undefined, {
          title: "Fusión complementaria registrada",
          description: `${acuse.origen.folio} quedó como antecedente de ${acuse.destino.folio}.`,
        });
      }
      abrirDialogo(false);
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.embarques.all }),
        qc.invalidateQueries({ queryKey: queryKeys.embarques.singleRoot }),
        qc.invalidateQueries({ queryKey: queryKeys.operaciones.stats(org) }),
        qc.invalidateQueries({ queryKey: queryKeys.profit.all }),
        ...[acuse.origen.id, acuse.destino.id].map(embarque =>
          qc.invalidateQueries({ queryKey: queryKeys.embarques.conceptosCosto(embarque) })),
      ]);
    } catch (error) {
      if (scope.isCurrent()) {
        setRevision(null);
        setMensaje(mensajeError(error));
      }
    } finally {
      setPendiente(false);
    }
  }

  const titulo = modalidad === "complementaria" ? "Fusionar expedientes complementarios" : "Fusionar duplicado documental";
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => abrirDialogo(true)}>Fusionar expedientes</Button>
      <ConfirmActionDialog
        open={open}
        onOpenChange={abrirDialogo}
        title={titulo}
        description="El expediente de esta pantalla quedará como antecedente histórico. El expediente que elijas seguirá representando la operación en los reportes."
        size="md"
        confirmLabel={modalidad === "complementaria" ? "Confirmar fusión complementaria" : "Confirmar fusión documental"}
        isPending={pendiente}
        confirmDisabled={!valido}
        onConfirm={fusionar}
      >
        <div className="space-y-2">
          <Label htmlFor="fusion-modalidad">Modalidad de fusión</Label>
          <select id="fusion-modalidad" className="w-full rounded-md border border-input bg-background px-3 py-2"
            value={modalidad} disabled={pendiente}
            onChange={event => {
              setModalidad(event.target.value === "complementaria" ? "complementaria" : "documental");
              limpiarRevision();
            }}>
            <option value="documental">Documental</option>
            <option value="complementaria">Complementaria con compras pagadas</option>
          </select>
        </div>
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
          <VistaPreviaFusion vista={vista} motivo={motivo} pendiente={pendiente} seleccion={seleccion} lista={!!costos}
            onMotivo={setMotivo} onSeleccion={cambiarAsignacion} onRevisar={() => { if (costos) void comparar(costos); }} />
        )}
      </ConfirmActionDialog>
    </>
  );
}
