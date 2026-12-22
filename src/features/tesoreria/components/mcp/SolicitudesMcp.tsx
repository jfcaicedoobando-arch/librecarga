import { SectionHeading } from "@/components/shared/SectionHeading";
import { formatFechaHora } from "@/lib/formatters";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/contexts/AuthContext";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { useTextoUrl } from "@/hooks/shared/useFiltroUrl";
import { useBandejaMcp } from "../../hooks/useSolicitudesMcp";
import { crearAcceso, revocarAcceso, type AccesoMcp, type SesionMcp } from "../../services/mcp";
import { RevisarMcp } from "./RevisarMcp";

type Props = { sesion: SesionMcp; accesos: AccesoMcp[]; actualizar: () => void };

function Accesos({ sesion, accesos, actualizar }: Props) {
  const [preparar, habilitar] = useState(false);
  const [credencial, mostrar] = useState<{ id: string; token: string }>();
  const [aviso, avisar] = useState("");
  const [ocupado, ocupar] = useState(false);

  async function cambiar(id?: string) {
    ocupar(true);
    avisar("");
    try {
      if (id) {
        await revocarAcceso(sesion, id);
        if (id === credencial?.id) mostrar(undefined);
        avisar("Acceso revocado. Sus propuestas pendientes ya no pueden aprobarse.");
      } else {
        mostrar(await crearAcceso(sesion, preparar));
      }
      actualizar();
    } catch {
      avisar("No se pudo confirmar el cambio. Actualiza la lista y verifica tus permisos. Se permiten cinco accesos activos.");
    } finally {
      ocupar(false);
    }
  }

  async function copiar(token: string) {
    try {
      await navigator.clipboard.writeText(token);
      avisar("Clave copiada. Guárdala en la configuración privada de tu cliente MCP.");
    } catch {
      avisar("No se pudo copiar la clave. Revisa el permiso del portapapeles.");
    }
  }

  return (
    <section className="space-y-2 rounded-md border p-3">
      <SectionHeading as="h3" variant="subsection">Mis accesos MCP en esta empresa</SectionHeading>
      <p>Permiten consultar las cuentas de la empresa durante 24 horas. El asistente nunca puede aprobar cambios.</p>
      <p className="break-all text-muted-foreground">Servidor MCP · {import.meta.env.VITE_SUPABASE_URL}/functions/v1/mcp-librecarga</p>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={preparar} onChange={e => habilitar(e.target.checked)} disabled={ocupado || !!credencial} />
        Permitir también preparar propuestas
      </label>
      {credencial ? (
        <div className="space-y-2" data-sentry-block="">
          <p>La clave del acceso {credencial.id.slice(0, 8)} sólo se puede copiar ahora. Úsala como token Bearer. Nunca la pegues en el chat.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={() => void copiar(credencial.token)}>Copiar clave</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => mostrar(undefined)}>Ya la guardé</Button>
          </div>
        </div>
      ) : (
        <Button type="button" size="sm" variant="outline" disabled={ocupado || accesos.length >= 5}
          onClick={() => void cambiar()}>Crear acceso de {preparar ? "consulta y preparación" : "consulta"}</Button>
      )}
      {aviso && <p role="status">{aviso}</p>}
      <ul>{accesos.map(a => (
        <li key={a.id} className="flex flex-wrap items-center gap-2 py-1">
          <span>{a.id.slice(0, 8)} · {a.preparar ? "Consultar y preparar" : "Consultar"} · Vence {formatFechaHora(a.vence)}</span>
          <Button type="button" size="sm" variant="outline" disabled={ocupado}
            aria-label={`Revocar acceso ${a.id.slice(0, 8)}`} onClick={() => void cambiar(a.id)}>Revocar</Button>
        </li>
      ))}</ul>
    </section>
  );
}

function Bandeja({ sesion, abrir }: { sesion: SesionMcp; abrir: (id: string) => void }) {
  const q = useBandejaMcp(sesion);
  if (q.isError) return <p role="alert">Verifica tu empresa y permisos antes de consultar propuestas.</p>;
  if (!q.data) return <p role="status">Consultando propuestas…</p>;
  return (
    <>
      <SectionHeading as="h3" variant="subsection">Mis propuestas recientes de esta cuenta</SectionHeading>
      <p>Revisa y decide en LibreCarga. Las propuestas vencen a los 30 minutos o cuando expire su acceso.</p>
      {!q.data.solicitudes.length && <p>Sin propuestas para esta cuenta.</p>}
      <ul>{q.data.solicitudes.map(s => (
        <li key={s.id}>
          <Button type="button" variant="link" className="h-auto whitespace-normal text-left" onClick={() => abrir(s.id)}>
            {s.fecha} · {s.accion} · {s.estado} · {s.id.slice(0, 8)}
          </Button>
        </li>
      ))}</ul>
      <Button type="button" size="sm" variant="outline" disabled={q.isFetching} onClick={() => void q.refetch()}>Actualizar lista</Button>
      <Accesos sesion={sesion} accesos={q.data.accesos} actualizar={() => void q.refetch()} />
    </>
  );
}

export function SolicitudesMcp({ cuenta }: { cuenta: string }) {
  const { organizationId: org } = useOrgActiva();
  const { user } = useAuth();
  const [id, abrir] = useTextoUrl("mcp");
  if (!org || !user) return null;
  const sesion = { org, cuenta, persona: user.id };
  if (!id) return <Button type="button" variant="outline" onClick={() => abrir("bandeja")}>Propuestas y accesos MCP</Button>;
  return (
    <section key={[org, cuenta, user.id, id].join("/")} className="my-3 space-y-3 rounded-lg border p-4 text-body-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionHeading as="h2" variant="section">LibreCarga · Propuestas MCP</SectionHeading>
        <Button type="button" size="sm" variant="outline" onClick={() => abrir(id === "bandeja" ? "" : "bandeja")}>
          {id === "bandeja" ? "Cerrar" : "Volver a mis propuestas"}
        </Button>
      </div>
      {id === "bandeja" ? <Bandeja sesion={sesion} abrir={abrir} /> : <RevisarMcp sesion={sesion} id={id} />}
    </section>
  );
}
