import { useEffect, useState } from "react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { formatFechaHora } from "@/lib/formatters";
import {
  completarRenovacion, crearAcceso, renovarAcceso, revocarAcceso,
  type AccesoMcp, type SesionAccesoMcp,
} from "../../services/mcp";
import { useConexionesMcp } from "../../hooks/useSolicitudesMcp";
import { usePermisosRepMcp } from "../../hooks/usePermisosRepMcp";
import { FormularioConexionMcp } from "./FormularioConexionMcp";
import { PermisoRepMcp } from "./PermisoRepMcp";

const estados = {
  pendiente: { etiqueta: "Pendiente de conexión", variante: "neutral" },
  conectada: { etiqueta: "Conectado", variante: "success" },
  por_vencer: { etiqueta: "Vence en menos de 24 horas", variante: "warning" },
  expirada: { etiqueta: "Expirado", variante: "destructive" },
  revocada: { etiqueta: "Revocado o sin permiso", variante: "neutral" },
} satisfies Record<AccesoMcp["estado"], { etiqueta: string; variante: BadgeProps["variant"] }>;

type Confirmacion = { anterior: AccesoMcp; reemplazo?: AccesoMcp };
type Credencial = Awaited<ReturnType<typeof crearAcceso>>;
const esActivo = (a: AccesoMcp) => a.estado !== "expirada" && a.estado !== "revocada";
const conexionesActivas = (datos?: { accesos: AccesoMcp[] }) => datos?.accesos.filter(esActivo) ?? [];

function ConexionDatos({ acceso }: { acceso: AccesoMcp }) {
  const { etiqueta, variante } = estados[acceso.estado];
  return (
    <div className="min-w-0 space-y-1 break-words">
      <p className="font-medium">{acceso.nombre} · {acceso.id.slice(0, 8)}</p>
      <Badge variant={variante}>{etiqueta}</Badge>
      <p>{acceso.modular ? "Consulta por módulos" : acceso.preparar ? "Consulta y preparación" : "Solo consulta"} · {acceso.modo === "oauth" ? "OAuth" : "Clave manual"}</p>
      <p className="text-muted-foreground">
        Emitido {formatFechaHora(acceso.creado)} · Vence {formatFechaHora(acceso.vence)}
      </p>
      {acceso.ultimo_uso && <p className="text-muted-foreground">Último uso {formatFechaHora(acceso.ultimo_uso)}</p>}
      {acceso.revocado && <p className="text-muted-foreground">Revocado {formatFechaHora(acceso.revocado)}</p>}
    </div>
  );
}

export function ConexionesMcp({ sesion }: { sesion: SesionAccesoMcp }) {
  const q = useConexionesMcp(sesion);
  const activos = conexionesActivas(q.data);
  const rep = usePermisosRepMcp(sesion, activos);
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
      <p role="alert" className="text-body-sm text-destructive">No se pudieron consultar tus conexiones. Comprueba que tu empresa esté habilitada para el piloto y que tengas permisos financieros.</p>
      <Button variant="outline" disabled={q.isFetching} onClick={() => void q.refetch()}>Reintentar</Button>
    </div>
  );
  if (!q.data) return <p role="status">Consultando conexiones…</p>;

  const { empresa, rfc, accesos } = q.data;
  const historial = accesos.filter(a => !esActivo(a));
  const lleno = activos.length >= 5;

  return (
    <>
      <p className="font-medium">{empresa} · {rfc}</p>
      <FormularioConexionMcp credencial={credencial} ocupado={ocupado} lleno={lleno} copiar={copiar}
        emitir={(nombre, preparar) => void ejecutar(async () => { mostrar(await crearAcceso(sesion, nombre, preparar)); })}
        ocultar={() => mostrar(undefined)} />

      <section className="lc-section lc-ledger space-y-3" aria-labelledby="conexiones-activas-mcp">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionHeading id="conexiones-activas-mcp" as="h2" variant="section">Conexiones activas ({activos.length} de 5)</SectionHeading>
          <Button variant="outline" disabled={q.isFetching || ocupado}
            onClick={() => { void q.refetch(); rep.actualizar(); }}>Actualizar conexiones</Button>
        </div>
        {rep.error && <p role="status">No se pudieron verificar los permisos de sustitución de REP. Actualiza las conexiones.</p>}
        {!activos.length && <p>Aún no tienes conexiones activas.</p>}
        <ul className="divide-y">
          {activos.map(a => {
            const anterior = activos.find(c => c.id === a.renovacion_de);
            const reemplazo = activos.find(c => c.renovacion_de === a.id);
            const habilitado = rep.accesos?.includes(a.id);
            return (
              <li key={a.id} className="space-y-2 py-3">
                <ConexionDatos acceso={a} />
                {a.modo === "oauth" && <p>Cuando este acceso venza o se revoque, solicita una nueva autorización OAuth para la empresa e inicia sesión en tu cliente.</p>}
                {reemplazo && <p>Renovación en curso. La clave anterior sigue activa.</p>}
                {anterior && !a.ultimo_uso && <p>Conecta el asistente con la nueva clave para completar la renovación.</p>}
                <div className="flex flex-wrap items-center gap-2">
                  {a.preparar && habilitado !== undefined && (
                    <PermisoRepMcp key={String(habilitado)} acceso={a} empresa={empresa + " · " + rfc}
                      habilitado={habilitado} ocupado={ocupado} actualizando={rep.actualizando}
                      guardar={() => ejecutar(async () => {
                        await rep.cambiar(a.id, !habilitado);
                        avisar(habilitado ? "Permiso de sustitución de REP retirado." : "Permiso concedido. Actualiza las herramientas en tu cliente MCP.");
                      })} />
                  )}
                  {anterior ? (
                    <Button variant="outline" onClick={() => confirmar({ anterior, reemplazo: a })} disabled={ocupado || !a.ultimo_uso}>
                      Completar renovación
                    </Button>
                  ) : a.modo === "clave" && !a.modular && !reemplazo && (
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

      {aviso && (
        <p role={error ? "alert" : "status"} className={error ? "text-body-sm text-destructive" : "text-body-sm text-muted-foreground"}>
          {aviso}
        </p>
      )}
      <section className="lc-section lc-ledger space-y-3" aria-labelledby="historial-mcp">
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
