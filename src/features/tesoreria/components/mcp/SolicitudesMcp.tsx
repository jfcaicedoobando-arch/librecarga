import { rutaAG06 } from "@/services/ag06";
import { useSyncExternalStore } from "react";
import { getSessionCacheGeneration, subscribeSessionCacheGeneration } from "@/lib/auth/sessionCacheRegistry";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/contexts/AuthContext";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { useTextoUrl } from "@/hooks/shared/useFiltroUrl";
import { useBandejaMcp } from "../../hooks/useSolicitudesMcp";
import type { SesionMcp } from "../../services/mcp";
import { RevisarMcp } from "./RevisarMcp";

const nombres: Record<string, string> = {
  clasificar: "Clasificación de evidencia", vinculos_individuales: "Vínculos individuales",
  corregir_lote: "Corrección de lote", pago_historico: "Pago histórico", traspaso_historico: "Traspaso histórico",
  factura_proveedor: "Captura de compra", reasignar: "Reasignación de compra", anticipo_proveedor: "Aplicación de anticipo",
  consolidacion_embarques: "Consolidación de embarques",
  apuntes_extracto: "Apuntes de extracto",
};
const etiqueta = (accion: string) => nombres[accion] ?? accion;

function Bandeja({ sesion, abrir, consulta: q }: {
  sesion: SesionMcp; abrir: (id: string) => void; consulta: ReturnType<typeof useBandejaMcp>;
}) {
  if (q.isError) return <p role="alert" className="text-body-sm text-destructive">Verifica tu empresa y permisos antes de consultar propuestas.</p>;
  if (!q.data) return <p role="status">Consultando propuestas…</p>;
  return (
    <>
      <SectionHeading as="h3" variant="subsection">{sesion.cuenta ? "Mis propuestas recientes de esta cuenta" : "Mis propuestas recientes de la empresa"}</SectionHeading>
      <p>Revisa y decide en LibreCarga. Las propuestas vencen a los 30 minutos o cuando expire su acceso.</p>
      {!q.data.solicitudes.length && <p>{sesion.cuenta ? "Sin propuestas para esta cuenta." : "Sin propuestas para esta empresa."}</p>}
      <ul>{q.data.solicitudes.map(s => {
        const ruta = rutaAG06(s);
        return (
        <li key={s.id}>
          {ruta ? (
            <Button asChild variant="link" className="h-auto whitespace-normal text-left">
              <Link to={ruta}>{s.fecha} · {etiqueta(s.accion)} · {s.estado} · {s.id.slice(0, 8)}</Link>
            </Button>
          ) : sesion.cuenta ? (
            <Button type="button" variant="link" className="h-auto whitespace-normal text-left" onClick={() => abrir(s.id)}>
              {s.fecha} · {etiqueta(s.accion)} · {s.estado} · {s.id.slice(0, 8)}
            </Button>
          ) : (
            <Button asChild variant="link" className="h-auto whitespace-normal text-left">
              <Link to={"?cuenta=" + s.cuenta + "&mcp=" + s.id}>
                {s.alias} · {s.fecha} · {etiqueta(s.accion)} · {s.estado}
              </Link>
            </Button>
          )}
        </li>
      ); })}</ul>
      <Button type="button" size="sm" variant="outline" disabled={q.isFetching} onClick={() => void q.refetch()}>Actualizar lista</Button>
      <Button asChild variant="link" size="sm"><Link to="/configuracion/integraciones/mcp">Administrar accesos MCP</Link></Button>
    </>
  );
}

export function SolicitudesMcp({ cuenta }: { cuenta: string }) {
  const { organizationId: org } = useOrgActiva();
  const { user } = useAuth();
  const [id, abrir] = useTextoUrl("mcp");
  const generacion = useSyncExternalStore(subscribeSessionCacheGeneration, getSessionCacheGeneration, getSessionCacheGeneration);
  if (!org || !user) return null;
  return <PanelPropuestas key={generacion} sesion={{ org, cuenta, persona: user.id }} id={id} abrir={abrir} />;
}

function PanelPropuestas({ sesion, id, abrir }: { sesion: SesionMcp; id: string; abrir: (id: string) => void }) {
  const consulta = useBandejaMcp(sesion, !id || id === "bandeja" || !sesion.cuenta);
  const pendientes = consulta.data?.solicitudes.filter(s => s.estado === "pendiente").length;
  if (!id) return (
    <Button type="button" variant="outline" onClick={() => abrir("bandeja")}>
      Propuestas de IA{pendientes ? " (" + pendientes + (pendientes >= 50 ? "+" : "") + " pendientes)" : ""}
    </Button>
  );
  return (
    <section key={[sesion.org, sesion.cuenta, sesion.persona, id].join("/")} className="lc-workspace my-3 space-y-3 text-body-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionHeading as="h2" variant="section">Propuestas de IA</SectionHeading>
        <Button type="button" size="sm" variant="outline" onClick={() => abrir(id === "bandeja" ? "" : "bandeja")}>
          {id === "bandeja" ? "Cerrar" : "Volver a mis propuestas"}
        </Button>
      </div>
      {id === "bandeja" || !sesion.cuenta ? <Bandeja sesion={sesion} abrir={abrir} consulta={consulta} /> : <RevisarMcp sesion={sesion} id={id} />}
    </section>
  );
}
