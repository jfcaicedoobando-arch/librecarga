import { useId, useState } from "react";
import { Link } from "react-router";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { MonthPickerMx } from "@/components/ui/month-picker-mx";
import { useDiaNegocio } from "@/hooks/shared/useDiaNegocio";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { usePilotoBancario } from "@/hooks/shared/usePilotoBancario";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";
import { PROFIT_READ_ROLES } from "@/lib/access/roleRouteSets";
import { useAuth } from "@/lib/contexts/AuthContext";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { useMargenServicio } from "../../hooks/useTerminacionServicio";
import type { ContextoServicio, MargenMes } from "../../services/terminacionServicio";

const importe = (n: number | null) => n === null ? "N/D" : formatCurrency(n, "MXN");
const fechas = (dias: string[]) => dias.length ? dias.map(d => formatDate(d)).join(", ") : "Sin registro";
const estados = {
  soporte: "Revisar soporte sustituido o retirado",
  sin_factura: "Falta la factura de venta",
  incompleto: "Revisar costos, ingresos y tipos de cambio",
  completo: "Documentación completa",
};
const estilo = "text-primary underline underline-offset-2";

function Servicio({ fila, abrir, contable }: {
  fila: MargenMes["filas"][number]; abrir: boolean; contable: boolean;
}) {
  return <li className="space-y-2 rounded-md border p-3">
    <p className="font-medium"><span className="font-mono">{fila.expediente}</span> · {formatDate(fila.fecha)} · {estados[fila.estado]}</p>
    <p>{fila.alcance} · {fila.documento} · Versión {fila.revision}</p>
    <p className="tabular-nums">Venta {importe(fila.venta)} · Costo {importe(fila.costo)} · Utilidad {importe(fila.utilidad)}</p>
    <div className="grid gap-1 sm:grid-cols-2">
      <p>Facturación · {fechas(fila.facturacion)}</p>
      <p>Cobro registrado · {fechas(fila.cobros)}</p>
      <p>Abono bancario vinculado · {fechas(fila.banco)}</p>
      <p>REP timbrado · {fechas(fila.rep)}</p>
    </div>
    {abrir && <div className="flex flex-wrap gap-4">
      <Link className={estilo} to={`/embarques/${fila.id}?tab=documentos`}>Documentos de <span className="font-mono">{fila.expediente}</span></Link>
      {contable && <Link className={estilo} to={`/embarques/${fila.id}?tab=conciliacion`}>Expediente contable de <span className="font-mono">{fila.expediente}</span></Link>}
    </div>}
  </li>;
}

function Pendientes({ pendientes, pagina, setPagina, abrir }: {
  pendientes: MargenMes["pendientes"]; pagina: number; setPagina: (n: number) => void; abrir: boolean;
}) {
  if (!pendientes.cantidad) return null;
  return <details>
    <summary className="min-h-11 cursor-pointer inline-flex items-center rounded focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring md:min-h-0">Sin fecha de servicio en toda la empresa ({pendientes.cantidad}). Aún sin asignar a un mes.</summary>
    <ul className="my-3 grid gap-2 sm:grid-cols-3">{pendientes.filas.map(e => <li key={e.id}>
      {abrir ? <Link className={`${estilo} font-mono`} to={`/embarques/${e.id}?tab=documentos`}>{e.expediente}</Link> : <span className="font-mono">{e.expediente}</span>}
    </li>)}</ul>
    {(pagina > 0 || pendientes.cantidad > 25) && <div className="flex gap-2">
      <Button variant="outline" type="button" disabled={!pagina} onClick={() => setPagina(pagina - 1)}>Anteriores</Button>
      <Button variant="outline" type="button" disabled={(pagina + 1) * 25 >= pendientes.cantidad}
        onClick={() => setPagina(pagina + 1)}>Siguientes</Button>
    </div>}
  </details>;
}

function Informe({ sesion, abrir, contable }: { sesion: ContextoServicio; abrir: boolean; contable: boolean }) {
  const fieldId = useId();
  const hoy = useDiaNegocio();
  const [mes, setMes] = useState(hoy.slice(0, 7));
  const [mesInvalido, setMesInvalido] = useState(false);
  const [pagina, setPagina] = useState(0);
  const consulta = useMargenServicio(sesion, mesInvalido ? "" : mes, pagina);
  const datos = consulta.data;
  return <section aria-label="Margen operativo por servicio" className="space-y-3 rounded-lg border p-4 text-body-sm">
    <SectionHeading as="h2" variant="section">Margen operativo por término del servicio</SectionHeading>
    <p>El mes corresponde al último compromiso cumplido. Los importes en MXN reflejan la documentación disponible hoy.
      Si falta soporte, el total queda pendiente. Los embarques sin fecha se muestran aparte.</p>
    <p>La facturación, el cobro, el abono y el REP pueden ocurrir en meses distintos. Verifica el periodo contable en la póliza de LibrePaq.</p>
    <Label htmlFor={fieldId}>Mes de terminación del servicio</Label>
    <MonthPickerMx
      id={fieldId}
      className="max-w-xs"
      value={mes}
      max={hoy.slice(0, 7)}
      clearable={false}
      onInvalidChange={setMesInvalido}
      onChange={(v) => { setMes(v); setPagina(0); }}
    />
    {consulta.isError ? <ErrorStateInline title="No se pudo consultar el margen" message="Verifica tu empresa y tus permisos."
      onRetry={() => void consulta.refetch()} /> : datos ? <>
      <p role="status" className="tabular-nums">Servicios con fecha en el mes · {datos.filas.length} · Utilidad {importe(datos.utilidad)}
        {" · Margen "}{datos.margen === null ? "N/D" : datos.margen + "%"}</p>
      <Pendientes pendientes={datos.pendientes} abrir={abrir} pagina={pagina} setPagina={setPagina} />
      {datos.filas.length === 0 ? (
        <EmptyStateInline message="Sin servicios registrados en este mes." density="compact" />
      ) : (
        <ul className="space-y-3">{datos.filas.map(fila => <Servicio key={fila.id} fila={fila} abrir={abrir} contable={contable} />)}</ul>
      )}
    </> : <p role="status">{consulta.isFetching ? "Consultando margen…" : "Selecciona un mes válido."}</p>}
  </section>;
}

export function MargenServicio() {
  const { user, effectiveRole: rol } = useAuth();
  const { organizationId: org } = useOrgActiva();
  const piloto = usePilotoBancario();
  if (!piloto || !org || !user || !rol || rol === "super_admin" || !PROFIT_READ_ROLES.includes(rol)) return null;
  return <Informe key={JSON.stringify([org, user.id, rol])} sesion={{ org, persona: user.id, rol }}
    abrir={hasRouteAccess(rol, "/embarques")} contable={hasRouteAccess(rol, "/contabilidad/librepaq")} />;
}
