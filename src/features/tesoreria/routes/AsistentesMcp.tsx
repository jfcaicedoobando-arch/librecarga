import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { useDocumentTitle } from "@/hooks/shared/useDocumentTitle";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { useAuth } from "@/lib/contexts/AuthContext";
import { tesoreria } from "../queryKeys";
import { formatFechaHora } from "@/lib/formatters";
import {
  completarRenovacion, crearAcceso, leerConexiones, renovarAcceso, revocarAcceso,
  type AccesoMcp, type SesionAccesoMcp,
} from "../services/mcp";

const servidor = (import.meta.env.VITE_SUPABASE_URL ?? "").replace(/\/+$/, "") + "/functions/v1/mcp-librecarga";
const etiquetas: Record<AccesoMcp["estado"], string> = {
  pendiente: "Pendiente de conexión",
  conectada: "Conectado",
  por_vencer: "Vence en menos de 24 horas",
  expirada: "Expirado",
  revocada: "Revocado o sin permiso",
};

const variantes: Record<AccesoMcp["estado"], BadgeProps["variant"]> = {
  pendiente: "neutral",
  conectada: "success",
  por_vencer: "warning",
  expirada: "destructive",
  revocada: "neutral",
};

type Confirmacion = { anterior: AccesoMcp; reemplazo?: AccesoMcp };
type Credencial = Awaited<ReturnType<typeof crearAcceso>>;
const esActivo = (a: AccesoMcp) => a.estado !== "expirada" && a.estado !== "revocada";

function ConexionDatos({ acceso }: { acceso: AccesoMcp }) {
  return (
    <div className="min-w-0 space-y-1 break-words">
      <p className="font-medium">{acceso.nombre} · {acceso.id.slice(0, 8)}</p>
      <Badge variant={variantes[acceso.estado]}>{etiquetas[acceso.estado]}</Badge>
      <p>{acceso.preparar ? "Consulta y preparación" : "Solo consulta"} · {acceso.modo === "oauth" ? "OAuth" : "Clave manual"}</p>
      <p className="text-muted-foreground">
        Emitido {formatFechaHora(acceso.creado)} · Vence {formatFechaHora(acceso.vence)}
      </p>
      {acceso.ultimo_uso && <p className="text-muted-foreground">Último uso {formatFechaHora(acceso.ultimo_uso)}</p>}
      {acceso.revocado && <p className="text-muted-foreground">Revocado {formatFechaHora(acceso.revocado)}</p>}
    </div>
  );
}

function Conexiones({ sesion }: { sesion: SesionAccesoMcp }) {
  const q = useQuery({
    queryKey: tesoreria.conexionesMcp(sesion.org, sesion.persona),
    queryFn: () => leerConexiones(sesion), retry: false, gcTime: 0, refetchInterval: 30_000,
  });
  const [nombre, setNombre] = useState("");
  const [preparar, habilitar] = useState(false);
  const [credencial, mostrar] = useState<Credencial>();
  const [confirmacion, confirmar] = useState<Confirmacion>();
  const [aviso, avisar] = useState("");
  const [error, marcarError] = useState(false);
  const [ocupado, ocupar] = useState(false);

  useEffect(() => {
    if (!credencial) return;
    const id = setTimeout(() => mostrar(undefined), 60_000);
    return () => clearTimeout(id);
  }, [credencial]);

  async function ejecutar(accion: () => Promise<void>) {
    ocupar(true);
    marcarError(false);
    avisar("");
    try {
      await accion();
      void q.refetch();
    } catch {
      marcarError(true);
      avisar("No se pudo confirmar el cambio. Actualiza y revisa permisos, vigencia y conexiones activas.");
    } finally {
      ocupar(false);
    }
  }

  function emitir(event: FormEvent) {
    event.preventDefault();
    void ejecutar(async () => { mostrar(await crearAcceso(sesion, nombre.trim(), preparar)); });
  }

  async function copiar(valor: string, texto: string) {
    try {
      await navigator.clipboard.writeText(valor);
      marcarError(false);
      avisar(texto);
    } catch {
      marcarError(true);
      avisar("No se pudo copiar. Revisa el permiso del portapapeles e inténtalo de nuevo.");
    }
  }

  function aplicarConfirmacion() {
    if (!confirmacion) return;
    const { anterior, reemplazo } = confirmacion;
    void ejecutar(async () => {
      if (reemplazo) await completarRenovacion(sesion, reemplazo.id);
      else await revocarAcceso(sesion, anterior.id);
      if (credencial?.id === anterior.id) mostrar(undefined);
      avisar(reemplazo ? "Renovación completada. La clave anterior quedó revocada." : "Clave revocada.");
      confirmar(undefined);
    });
  }

  if (q.isError) return (
    <div className="space-y-2">
      <p role="alert">No se pudieron consultar tus conexiones. Comprueba que tu empresa esté habilitada para el piloto y que tengas permisos financieros.</p>
      <Button variant="outline" disabled={q.isFetching} onClick={() => void q.refetch()}>Reintentar</Button>
    </div>
  );
  if (!q.data) return <p role="status">Consultando conexiones…</p>;

  const { empresa, rfc, accesos } = q.data;
  const activos = accesos.filter(esActivo);
  const historial = accesos.filter(a => !esActivo(a));
  const lleno = activos.length >= 5;

  return (
    <>
      <p className="font-medium">{empresa} · {rfc}</p>
      <section className="space-y-3 rounded-md border p-4" aria-labelledby="conectar-mcp">
        <SectionHeading id="conectar-mcp" as="h2" variant="section">Conectar asistente</SectionHeading>
        <p>El acceso dura 7 días desde su emisión y aplica a las cuentas de esta empresa. Las propuestas se revisan en Tesorería.</p>
        <p className="break-all text-muted-foreground">{servidor}</p>
        <Button variant="outline" onClick={() => void copiar(servidor, "Dirección del servidor MCP copiada.")}>Copiar dirección del servidor</Button>
        <details className="space-y-2">
          <summary className="cursor-pointer font-medium">Configurar Codex</summary>
          <p>Agrega el servidor HTTP con esta dirección y configura la clave mediante una variable de entorno privada o el almacenamiento seguro de tu cliente. La clave se envía como token Bearer. Evita pegarla en conversaciones o guardarla en texto plano.</p>
        </details>
        {credencial ? (
          <div className="space-y-2" data-sentry-block="">
            <p>Clave {credencial.id.slice(0, 8)} disponible para copiar durante un minuto. Vence {formatFechaHora(credencial.vence)}.</p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void copiar(credencial.token, "Clave copiada. Guárdala en la configuración privada de tu cliente MCP.")}>Copiar clave</Button>
              <Button variant="outline" onClick={() => mostrar(undefined)}>Ya la guardé</Button>
            </div>
          </div>
        ) : (
          <form className="space-y-3" onSubmit={emitir}>
            <label className="block max-w-md space-y-1">
              <span>Nombre del asistente</span>
              <Input id="nombre-asistente-mcp" value={nombre} placeholder="Codex" maxLength={60} onChange={event => setNombre(event.target.value)} required />
            </label>
            <label className="flex min-h-10 items-center gap-2">
              <input type="checkbox" checked={preparar} onChange={event => habilitar(event.target.checked)} />
              Permitir también preparar propuestas
            </label>
            <Button type="submit" disabled={ocupado || lleno || !nombre.trim()}>Generar clave por 7 días</Button>
            {lleno && <p>Ya tienes cinco conexiones activas. Revoca una para emitir otra.</p>}
          </form>
        )}
      </section>

      <section className="space-y-3 rounded-md border p-4" aria-labelledby="conexiones-activas-mcp">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionHeading id="conexiones-activas-mcp" as="h2" variant="section">Conexiones activas ({activos.length} de 5)</SectionHeading>
          <Button variant="outline" disabled={q.isFetching} onClick={() => void q.refetch()}>Actualizar conexiones</Button>
        </div>
        {!activos.length && <p>Aún no tienes conexiones activas.</p>}
        <ul className="divide-y">
          {activos.map(a => {
            const anterior = activos.find(c => c.id === a.renovacion_de);
            const reemplazo = activos.find(c => c.renovacion_de === a.id);
            return (
              <li key={a.id} className="space-y-2 py-3">
                <ConexionDatos acceso={a} />
                {a.modo === "oauth" && <p>Cuando este acceso venza o se revoque, solicita una nueva autorización OAuth para la empresa e inicia sesión en tu cliente.</p>}
                {reemplazo && <p>Renovación en curso. La clave anterior sigue activa.</p>}
                {anterior && !a.ultimo_uso && <p>Conecta el asistente con la nueva clave para completar la renovación.</p>}
                <div className="flex flex-wrap gap-2">
                  {anterior ? (
                    <Button variant="outline" onClick={() => confirmar({ anterior, reemplazo: a })} disabled={ocupado || !a.ultimo_uso}>
                      Completar renovación
                    </Button>
                  ) : a.modo === "clave" && !reemplazo && (
                    <Button variant="outline" disabled={ocupado || lleno || !!credencial}
                      onClick={() => void ejecutar(async () => { mostrar(await renovarAcceso(sesion, a.id)); })}>Renovar acceso</Button>
                  )}
                  <Button variant="outline" disabled={ocupado} onClick={() => confirmar({ anterior: a })}>Revocar clave</Button>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {aviso && <p role={error ? "alert" : "status"}>{aviso}</p>}
      <section className="space-y-3 rounded-md border p-4" aria-labelledby="historial-mcp">
        <SectionHeading id="historial-mcp" as="h2" variant="section">Historial de conexiones</SectionHeading>
        {!historial.length && <p>Las conexiones expiradas y revocadas aparecerán aquí.</p>}
        <ul className="divide-y">{historial.slice(0, 50).map(a => (
          <li key={a.id} className="space-y-2 py-3">
            <ConexionDatos acceso={a} />
            {a.estado === "revocada" && !a.revocado && (
              <Button variant="outline" disabled={ocupado} onClick={() => confirmar({ anterior: a })}>Revocar clave</Button>
            )}
          </li>
        ))}</ul>
      </section>

      <ConfirmActionDialog
        open={!!confirmacion}
        onOpenChange={open => { if (!open) confirmar(undefined); }}
        title={confirmacion?.reemplazo ? "Completar renovación" : "Revocar clave"}
        description={confirmacion && (
          <>
            <p>{confirmacion.anterior.nombre} · {empresa} · {rfc}</p>
            <p>Se desactivará esta clave y se cerrarán {confirmacion.anterior.pendientes} propuestas pendientes. Los registros aprobados se conservan.</p>
          </>
        )}
        confirmLabel={confirmacion?.reemplazo ? "Completar renovación" : "Confirmar revocación"}
        variant="destructive"
        isPending={ocupado}
        onConfirm={aplicarConfirmacion}
      />
    </>
  );
}

export default function AsistentesMcp() {
  useDocumentTitle("Asistentes de IA y MCP");
  const { organizationId: org } = useOrgActiva();
  const { user } = useAuth();
  return (
    <PageContainer>
      <PageHeader title="Asistentes de IA y MCP" description="Administra las conexiones de la empresa activa."
        actions={<Button asChild variant="outline"><Link to="/tesoreria/conciliacion?mcp=bandeja">Ir a propuestas de IA</Link></Button>} />
      {org && user ? <Conexiones key={org + "/" + user.id} sesion={{ org, persona: user.id }} /> : <p>Selecciona una empresa.</p>}
    </PageContainer>
  );
}
