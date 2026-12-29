import { useState } from "react";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { Link } from "react-router";
import { ArrowRightLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ROUTES } from "@/constants/routes";
import { useOrgFilter } from "@/hooks/shared/useOrgFilter";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { useAuth } from "@/lib/contexts/AuthContext";
import { formatCurrency } from "@/lib/formatters";
import { useReasignacionFactura, useRefrescarReasignacion } from "../../hooks/useReasignacionFactura";
import { decidirReasignacion, mensajeReasignacion, type CambioEmbarque, type Revision } from "../../services/reasignarFactura";
import type { FacturaCxP } from "../../types";

interface Props { factura: FacturaCxP; solicitud: string | null }

export function ReasignarFactura(props: Props) {
  const { user, effectiveRole } = useAuth();
  const { organizationId, orgListo } = useOrgFilter();
  if (!user || !organizationId || !orgListo) return null;
  const clave = JSON.stringify([user.id, organizationId, effectiveRole, props.factura.id, props.solicitud]);
  return <Editor key={clave} {...props} org={organizationId} clave={clave} />;
}

function SeleccionCosto({ costos, opciones, costo, seleccionar, ocupado }: Pick<ReturnType<typeof useReasignacionFactura>, "costos" | "opciones"> & {
  costo: string; seleccionar: (id: string) => void; ocupado: boolean;
}) {
  return <>
      {costos.isPending ? <p role="status">Buscando costos pendientes…</p> : costos.isError
        ? <p role="alert">No se pudieron consultar los costos. <Button variant="link" onClick={() => void costos.refetch()}>Reintentar</Button></p>
        : !opciones?.length ? <p>Sin costos pendientes del mismo proveedor, moneda e importe en otro embarque. Verifica que el destino esté abierto.</p>
          : <div className="space-y-1">
            <Label htmlFor="reasignar-costo">Costo de destino</Label>
            <Select value={costo} onValueChange={seleccionar} disabled={ocupado}>
              <SelectTrigger id="reasignar-costo"><SelectValue placeholder="Selecciona un embarque y su costo" /></SelectTrigger>
              <SelectContent>{opciones.map(c => <SelectItem key={c.id} value={c.id}>
                {c.embarque_expediente} · {c.concepto} · {formatCurrency(c.monto, c.moneda)}
              </SelectItem>)}</SelectContent>
            </Select>
          </div>}
  </>;
}

function Editor({ factura: f, solicitud, org, clave }: Props & { org: string; clave: string }) {
  const [abierto, abrir] = useState(solicitud !== null);
  const [costo, seleccionar] = useState("");
  const [ocupado, ocupar] = useState(false);
  const [resultado, terminar] = useState("");
  const { costos, opciones, visible, consulta, manual } = useReasignacionFactura({
    factura: f, solicitud, org, clave, costo, activo: abierto && !resultado,
  });
  if (resultado) return <p role="status" className="rounded-md border p-3 text-body-sm">{resultado}</p>;
  if (!abierto) return <Button variant="outline" size="sm" onClick={() => abrir(true)}>
    <ArrowRightLeft aria-hidden />Reasignar embarque
  </Button>;

  return <section aria-label="Reasignación de factura" className="space-y-3 rounded-lg border p-4 text-body-sm">
    <SectionHeading as="h2" actions={manual &&
      <Button variant="ghost" size="sm" disabled={ocupado} onClick={() => { abrir(false); seleccionar(""); }}>Cancelar</Button>}>
      {manual ? "Reasignar embarque" : "Propuesta de reasignación"}
    </SectionHeading>
    {manual && <SeleccionCosto {...{ costos, opciones, costo, seleccionar, ocupado }} />}
    {visible && (consulta.isFetching ? <p role="status">Verificando factura, ajuste y costos…</p>
      : consulta.isError ? <p role="alert">{mensajeReasignacion(consulta.error)} <Button variant="link" onClick={() => void consulta.refetch()}>Volver a revisar</Button></p>
        : consulta.data && <Decision key={consulta.data.cambio.version} revision={consulta.data} ocupado={ocupado} ocupar={ocupar} terminar={terminar} />)}
  </section>;
}

function Comparacion({ cambio: c }: { cambio: CambioEmbarque }) {
  return <div className="space-y-2 break-words">
    <p>{c.folio} · {c.proveedor} · {c.folioProveedor} · <strong>{formatCurrency(c.total, c.moneda)}</strong></p>
    <div className="grid gap-2 sm:grid-cols-2">
      {(["Origen", "Destino"] as const).map(lado => <div key={lado} className="min-w-0 rounded-md bg-muted p-3">
        <SectionHeading as="h3" variant="subsection">{lado} · <Link className="underline" to={ROUTES.EMBARQUES + "/" + (lado === "Origen" ? c.origen : c.destino)}>{c[`expediente${lado}`]}</Link></SectionHeading>
        <p>BL house · {c[`house${lado}`] || "Sin dato"}</p>
        <p>BL master · {c[`bl${lado}`] || "Sin dato"}</p>
        <p>Contenedor · {c[`contenedor${lado}`] || "Sin dato"}</p>
        <p className="font-medium">{c[`concepto${lado}`]} · {lado === "Origen" ? "Quedará pendiente" : "Quedará liquidado"}</p>
      </div>)}
    </div>
    {c.houseOrigen && c.houseOrigen === c.houseDestino && <p className="font-medium">Ambos embarques tienen el mismo BL house. Compara también el BL master y el contenedor con el documento.</p>}
    <p>Se reasignará el costo de {formatCurrency(c.importe, c.moneda)} junto con la factura y sus adjuntos ({c.adjuntos}).
      El ajuste se conserva, el saldo sigue en cero y no se crea otro pago ni movimiento bancario.</p>
    <p>El costo facturado disminuye en origen y aumenta en destino. Revisa la utilidad de ambos embarques al completar los costos.
      Los envíos a LibrePaq siguen en pausa.</p>
    {c.porRevisar > 0 && <p>Documentos pendientes del proveedor en destino · {c.porRevisar}. Revísalos en el <Link className="underline" to="/compras/buzon">buzón</Link> antes de capturar otra factura.</p>}
  </div>;
}

interface DecisionProps {
  revision: Revision;
  ocupado: boolean;
  ocupar: (valor: boolean) => void;
  terminar: (texto: string) => void;
}

function Decision({ revision, ocupado, ocupar, terminar }: DecisionProps) {
  const { cambio, propuesta } = revision;
  const refrescar = useRefrescarReasignacion();
  const [error, avisar] = useState("");
  const [motivo, escribir] = useState(propuesta?.motivo ?? "");
  const [intento, renovar] = useState(() => crypto.randomUUID());
  const [revisado, verificar] = useState(false);
  if (propuesta && propuesta.estado !== "pendiente") {
    return <p role="status">Propuesta {propuesta.estado}. Consulta la factura y el historial para revisar el estado actual.</p>;
  }
  const autorizado = revisado && motivo.trim().length >= 20 && motivo.trim().length <= 400;
  async function decidir(aprobar: boolean) {
    if (ocupado || (aprobar && !autorizado)) return;
    const scope = captureAuthOperationScope();
    ocupar(true);
    avisar("");
    try {
      await decidirReasignacion(revision, aprobar, motivo, intento);
      if (!scope.isCurrent()) return;
      terminar(aprobar ? "Factura reasignada y aprobada en " + cambio.expedienteDestino + ". Se conservó el ajuste." : "Propuesta rechazada. La factura se conserva sin cambios.");
      refrescar(cambio.factura);
    } catch (e) {
      if (scope.isCurrent()) avisar(mensajeReasignacion(e));
    } finally {
      if (scope.isCurrent()) ocupar(false);
    }
  }
  return <>
    <Comparacion cambio={cambio} />
    {propuesta ? <p className="break-words"><strong>Motivo propuesto</strong> · {motivo}</p> : <div className="space-y-1">
      <Label htmlFor="reasignar-motivo">Motivo de la reasignación (20 a 400 caracteres)</Label>
      <Textarea id="reasignar-motivo" value={motivo} maxLength={400} disabled={ocupado}
        onChange={e => { escribir(e.target.value); verificar(false); renovar(crypto.randomUUID()); }} />
    </div>}
    <div className="flex items-start gap-2">
      <Checkbox id="reasignar-verificado" disabled={ocupado} checked={revisado} onCheckedChange={v => verificar(v === true)} />
      <Label htmlFor="reasignar-verificado">Verifiqué el documento, el embarque y el costo de destino.</Label>
    </div>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <Button disabled={!autorizado || ocupado} onClick={() => void decidir(true)}>Reasignar y aprobar factura</Button>
      {propuesta && <Button variant="outline" disabled={ocupado} onClick={() => void decidir(false)}>Rechazar propuesta</Button>}
    </div>
  </>;
}
