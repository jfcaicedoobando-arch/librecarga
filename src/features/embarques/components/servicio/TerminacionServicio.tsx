import { useId, useState } from "react";
import { AlertCircle } from "lucide-react";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useDiaNegocio } from "@/hooks/shared/useDiaNegocio";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { usePilotoBancario } from "@/hooks/shared/usePilotoBancario";
import { useAuth } from "@/lib/contexts/AuthContext";
import { formatDate, formatFechaHora } from "@/lib/formatters";
import { usePayloadRequestId } from "@/lib/idempotency";
import { useTerminacionServicio } from "../../hooks/useTerminacionServicio";
import type { ContextoServicio, RegistroServicio } from "../../services/terminacionServicio";
import type { DocumentoEmbarqueRow, EmbarqueRow } from "../../types/embarque";

type Documento = Pick<DocumentoEmbarqueRow, "id" | "archivo" | "nombre" | "estado" | "updated_at">;
type Props = {
  embarque: Pick<EmbarqueRow, "id" | "organization_id" | "estado">;
  documentos: Documento[];
  canEdit: boolean;
};

function Historial({ vigente, historial }: RegistroServicio) {
  const actual = historial[0];
  if (!actual) return <p>Pendiente de documentar.</p>;
  return <>
    <p role="status">Versión {actual.revision} · {formatDate(actual.fecha)} · {actual.alcance} · {actual.documento}</p>
    {!vigente && (
      <Alert variant="destructive">
        <AlertCircle className="size-4" aria-hidden="true" />
        <AlertDescription>
          El soporte cambió o se retiró. Revisa el archivo y registra una corrección para recuperar el margen.
        </AlertDescription>
      </Alert>
    )}
    <details>
      <summary>Historial y motivos</summary>
      <ul className="space-y-2 py-2">{historial.map(v => (
        <li key={v.id}>
          <p>{formatDate(v.fecha)} · {v.alcance} · {v.documento}</p>
          <p>{v.motivo} · Registrado el {formatFechaHora(v.registrado)} por {v.autor}</p>
        </li>
      ))}</ul>
    </details>
  </>;
}

function Formulario({ documentos, registro, guardar }: {
  documentos: Documento[]; registro: RegistroServicio;
  guardar: ReturnType<typeof useTerminacionServicio>["guardar"];
}) {
  const fieldId = useId();
  const hoy = useDiaNegocio();
  const solicitud = usePayloadRequestId();
  const actual = registro.historial[0];
  const [abierto, setAbierto] = useState(false);
  const [fecha, setFecha] = useState(actual?.fecha ?? "");
  const [alcance, setAlcance] = useState(actual?.alcance ?? "");
  const [documento, setDocumento] = useState("");
  const [motivo, setMotivo] = useState("");
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const listo = Boolean(fecha && !fechaInvalida && fecha <= hoy && alcance.trim() && motivo.trim() && documentos.some(d => d.id === documento));
  if (!documentos.length) return <p>Adjunta el soporte en la lista de documentos de este embarque para poder registrar la fecha.</p>;
  if (!abierto) return <Button type="button" variant="outline" onClick={() => setAbierto(true)}>
    {actual ? "Registrar corrección" : "Registrar término del servicio"}
  </Button>;
  return <form className="space-y-3" onSubmit={event => {
    event.preventDefault();
    if (!listo || guardar.isPending) return;
    const datos = { fecha, documento, alcance: alcance.trim(), motivo: motivo.trim(), revision: actual?.revision ?? 0 };
    guardar.mutate({ ...datos, solicitud: solicitud.get(JSON.stringify(datos)) });
  }}>
    <fieldset disabled={guardar.isPending} className="grid gap-2">
      <Label htmlFor={fieldId + "-fecha"}>Fecha efectiva de terminación</Label>
      <DatePickerMx id={fieldId + "-fecha"} value={fecha} onChange={setFecha} onInvalidChange={setFechaInvalida} max={hoy} disabled={guardar.isPending} aria-required />
      <Label htmlFor={fieldId + "-alcance"}>Servicio contratado y último compromiso cumplido</Label>
      <Textarea id={fieldId + "-alcance"} value={alcance} onChange={e => setAlcance(e.target.value)} required maxLength={400} />
      <Label htmlFor={fieldId + "-doc"}>Documento que acredita el cumplimiento</Label>
      <Select value={documento || undefined} onValueChange={setDocumento} required>
        <SelectTrigger id={fieldId + "-doc"} className="w-full" aria-required="true">
          <SelectValue placeholder="Selecciona un archivo adjunto" />
        </SelectTrigger>
        <SelectContent>
          {documentos.map(d => <SelectItem key={d.id} value={d.id}>{d.nombre}</SelectItem>)}
        </SelectContent>
      </Select>
      <Label htmlFor={fieldId + "-motivo"}>Justificación de la fecha o corrección</Label>
      <Textarea id={fieldId + "-motivo"} value={motivo} onChange={e => setMotivo(e.target.value)} required maxLength={400} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!listo || guardar.isPending}>Guardar fecha de servicio</Button>
        <Button type="button" variant="outline" onClick={() => setAbierto(false)}>Cancelar</Button>
      </div>
    </fieldset>
  </form>;
}

function Registro({ sesion, id, documentos, adjuntos }: {
  sesion: ContextoServicio; id: string; documentos: Documento[]; adjuntos: string;
}) {
  const { consulta, guardar } = useTerminacionServicio(sesion, id, adjuntos);
  if (consulta.isError) return <ErrorStateInline title="No se pudo consultar el servicio"
    message="Revisa tu acceso al expediente." onRetry={() => void consulta.refetch()} />;
  if (!consulta.data) return <p role="status">Consultando servicio…</p>;
  return <>
    <Historial {...consulta.data} />
    {guardar.isError && (
      <Alert variant="destructive">
        <AlertCircle className="size-4" aria-hidden="true" />
        <AlertDescription className="flex flex-wrap items-center gap-2">
          <span>{guardar.error.message}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void consulta.refetch()}>Actualizar</Button>
        </AlertDescription>
      </Alert>
    )}
    <Formulario key={consulta.data.historial[0]?.id ?? "inicial"} documentos={documentos} registro={consulta.data} guardar={guardar} />
  </>;
}

export function TerminacionServicio({ embarque, documentos, canEdit }: Props) {
  const { organizationId: org } = useOrgActiva();
  const { user, effectiveRole: rol } = useAuth();
  const piloto = usePilotoBancario();
  if (!piloto || !canEdit || !org || !user || !rol || rol === "super_admin" || embarque.organization_id !== org ||
      ["Cotización", "Borrador", "Cancelado"].includes(embarque.estado)) return null;
  const recibidos = documentos.filter(d => d.archivo && ["Recibido", "Validado"].includes(d.estado));
  const adjuntos = JSON.stringify(recibidos.map(d => [d.id, d.updated_at]));
  return <section aria-label="Término del servicio" className="mb-4 space-y-3 rounded-lg border p-4 text-body-sm">
    <SectionHeading as="h2" variant="section">Término del servicio contratado</SectionHeading>
    <p>Esta fecha define el mes del margen operativo. Usa el último compromiso del contrato, aunque el cobro o el cierre administrativo ocurran después.</p>
    <Registro key={JSON.stringify([org, user.id, rol, embarque.id, adjuntos])} sesion={{ org, persona: user.id, rol }}
      id={embarque.id} documentos={recibidos} adjuntos={adjuntos} />
  </section>;
}
