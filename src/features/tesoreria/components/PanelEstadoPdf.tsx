import { useSyncExternalStore } from "react";
import { getSessionCacheGeneration, subscribeSessionCacheGeneration } from "@/lib/auth/sessionCacheRegistry";
import { Button } from "@/components/ui/button";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { formatDate } from "@/lib/formatters";
import { SubirEstadoPdf } from "./SubirEstadoPdf";
import { RetirarEstadoPdf } from "./RetirarEstadoPdf";
import { bancoPdf, terminacionPdf, type CuentaPdf } from "../domain/estadoPdf";
import { useEstadoPdf } from "../hooks/useEstadoPdf";
import { useCierrePdf, type AvisoCierre } from "../hooks/useCierrePdf";
import type { EstadoPdf } from "../services/estadoPdf";
import { EditorEstadoPdf } from "./EditorEstadoPdf";
import { HistorialCotejoPdf } from "./HistorialCotejoPdf";

const causas: Record<string, string> = {
  LC_BANK_ACCOUNT: "Pide al despacho revisar la cuenta y la moneda en LibrePaq.",
  LC_BANK_CATALOG: "Pide al despacho comprobar el banco, la terminación y la moneda en el catálogo de LibrePaq.",
  LC_BANK_RECEIPT: "No se pudo validar el acuse. Reintenta la entrega del mismo PDF.",
  LC_BANK_OVERLAP: "Pide al despacho revisar si ya existe evidencia para este periodo.",
  LC_BANK_MATCHED: "Hay movimientos conciliados. Coordina la corrección con el despacho.",
  LC_BANK_UPGRADE: "El despacho necesita actualizar LibrePaq. El original sigue guardado. Reintenta la entrega después de la actualización.",
  LC_BANK_LOCKED: "El periodo está cerrado. Solicita revisión al despacho.",
  LC_SUSPENDED: "Comprueba que el enlace con LibrePaq siga autorizado.",
  LC_UNAVAILABLE: "LibrePaq no está disponible. Puedes reintentar más tarde.",
};

function Entrega({ estado }: { estado: EstadoPdf }) {
  const { version, deliveredVersion, reason } = estado;
  const pendiente = deliveredVersion < version;
  if (estado.status === "withdrawn") return (
    <div className="space-y-1">
      <p>{pendiente ? "Retiro pendiente de acuse de LibrePaq" : "Retiro confirmado por LibrePaq · versión " + version}</p>
      {pendiente && reason && <p role="alert" className="text-body-sm text-destructive">{causas[reason] ?? "Verifica el enlace y reintenta el retiro."}</p>}
    </div>
  );
  return (
    <div className="space-y-1">
      <p>Original privado guardado en LibreCarga.</p>
      {deliveredVersion > 0 && <>
        <p>{(deliveredVersion === 1 ? "PDF original recibido" : "Lectura del PDF recibida") + " por LibrePaq · versión " + deliveredVersion}</p>
        <p>Este acuse confirma la recepción. El despacho revisa la conciliación y las pólizas por separado.</p>
      </>}
      {pendiente && <p>{deliveredVersion > 0
        ? "Entrega de la versión " + version + " pendiente."
        : "Entrega a LibrePaq pendiente de acuse. Conserva esta carga y reintenta desde aquí."}</p>}
      {pendiente && reason && <p role="alert" className="text-body-sm text-destructive">{causas[reason] ?? "Revisa el enlace con LibrePaq antes de reintentar."}</p>}
    </div>
  );
}

function estatus(estado: EstadoPdf) {
  if (estado.status === "withdrawn") return "Retirado";
  if (estado.status === "verified") return estado.lectura?.lines.length === 0
    ? "Cifras comprobadas · sin movimientos" : "Cifras comprobadas";
  return estado.status === "review" ? "Lectura por revisar" : "Lectura pendiente";
}

function admitePdf(cuenta: CuentaPdf) {
  return bancoPdf(cuenta.banco) && ["MXN", "USD"].includes(cuenta.moneda) && terminacionPdf(cuenta).length === 4;
}

type PropsPdf = { cuenta: CuentaPdf; mes: string } & AvisoCierre;
export function PanelEstadoPdf({ cuenta, mes, onCierre }: PropsPdf) {
  const generacion = useSyncExternalStore(subscribeSessionCacheGeneration, getSessionCacheGeneration, getSessionCacheGeneration);
  if (!admitePdf(cuenta))
    return <p>Para leer PDF revisa el banco, la moneda y el número de cuenta. Admite BBVA y Banco BASE en MXN y USD.</p>;
  const key = JSON.stringify([generacion, cuenta.organization_id, cuenta.id, cuenta.banco, terminacionPdf(cuenta), cuenta.moneda, mes]);
  return <ListaPdf key={key} cuenta={cuenta} mes={mes} onCierre={onCierre} />;
}

function ListaPdf(props: PropsPdf) {
  const { cuenta, mes } = props;
  const control = useEstadoPdf(cuenta, mes);
  const { consulta, accion, revision, leyendo, aviso } = control;
  // Un refresco denegado nunca deja visibles las filas o el editor de una consulta anterior.
  const lista = consulta.isSuccess ? consulta.data : [];
  const ocupado = accion.isPending;
  useCierrePdf(props, lista, consulta.isFetching, ocupado);
  const tieneVerificado = lista.some((estado) => estado.status === "verified");
  const [rolAviso, colorAviso] = accion.isError ? ["alert", "text-destructive"] : ["status", "text-muted-foreground"];
  const formulario = (
    <div className="space-y-2 text-muted-foreground">
      <p>LibreCarga comparte el PDF automáticamente con el despacho en LibrePaq, incluso con los envíos contables en pausa.
        Con la cuenta identificada en ambos sistemas, puedes cargar el PDF aunque el despacho aún no haya asignado un auxiliar.</p>
      <p>La entrega del documento no concilia movimientos ni genera pólizas.</p>
      <p>La IA leerá los movimientos para que puedas revisarlos. El proveedor de IA puede conservar el documento.</p>
      <p>Antes de cargar, verifica la cuenta y las fechas impresas en el PDF.</p>
      <SubirEstadoPdf key={lista.length} cuenta={cuenta} mes={mes} bloqueado={ocupado || !!revision || !consulta.isSuccess}
        cargar={(archivo, desde, hasta) => accion.mutate({ tipo: "cargar", archivo, desde, hasta })} />
    </div>
  );

  return (
    <section className="space-y-3 rounded-md border bg-card p-3 text-body-sm" aria-label="PDF del estado bancario">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionHeading as="h3" variant="subsection" className="min-w-0 max-w-full">
          <span className="whitespace-normal wrap-anywhere">{cuenta.banco} · terminación {terminacionPdf(cuenta)} · {cuenta.moneda} · {mes}</span>
        </SectionHeading>
        <Button type="button" variant="ghost" size="sm" disabled={ocupado || consulta.isFetching}
          onClick={() => void consulta.refetch()}>Actualizar lista</Button>
      </div>
      {consulta.isLoading && <p role="status">Buscando PDF del periodo…</p>}
      {consulta.isError && <p role="alert" className="text-body-sm text-destructive">No se pudo consultar la lista. Revisa tu conexión y actualiza.</p>}
      {consulta.isSuccess && lista.length === 0 && <p>Sin PDF para esta cuenta y periodo.</p>}
      {ocupado && <p role="status">{leyendo ? "Lectura con IA en curso…" : "Procesando solicitud…"}</p>}
      {consulta.isSuccess && aviso && (
        <p role={rolAviso} className={`text-body-sm ${colorAviso}`}>
          {aviso}
        </p>
      )}
      {lista.map((estado) => (
        <DocumentoPdf key={estado.id} cuenta={cuenta} estado={estado} control={control} />
      ))}
      {consulta.isSuccess && <RevisionPdf cuenta={cuenta} control={control} lista={lista} />}
      {tieneVerificado ? (
        <details className="border-t pt-2">
          <summary className="cursor-pointer font-medium focus-visible:outline-2 focus-visible:outline-ring">
            Cargar otro PDF
          </summary>
          <div className="mt-2">{formulario}</div>
        </details>
      ) : formulario}
    </section>
  );
}

function RevisionPdf({ cuenta, control, lista }: {
  cuenta: CuentaPdf;
  control: ReturnType<typeof useEstadoPdf>;
  lista: EstadoPdf[];
}) {
  const { revision, editar, accion } = control;
  if (!revision) return null;
  const actual = lista.find((e) => e.id === revision.id);
  if (actual?.status === "withdrawn") return (
    <Button type="button" variant="outline" onClick={() => editar(null)}>Cerrar revisión del PDF retirado</Button>
  );
  return (
    <EditorEstadoPdf key={revision.id + ":" + revision.version + ":" + revision.support} estado={revision} cuenta={cuenta}
      ocupado={accion.isPending} obsoleto={actual?.version !== revision.version || actual.support !== revision.support} cerrar={() => editar(null)}
      guardar={(lectura, decision, diferenciaLocal) =>
        accion.mutateAsync({ tipo: "guardar", estado: revision, lectura, decision, diferenciaLocal }).catch(() => undefined)} />
  );
}

function Acuse({ estado }: { estado: EstadoPdf }) {
  if (estado.status !== "verified" || estado.deliveredVersion < estado.version) return <Entrega estado={estado} />;
  return (
    <details>
      <summary className="cursor-pointer py-1 font-medium">Recibido en LibrePaq · Ver acuse</summary>
      <Entrega estado={estado} />
    </details>
  );
}

function DocumentoPdf({ cuenta, estado, control }: {
  cuenta: CuentaPdf;
  estado: EstadoPdf;
  control: ReturnType<typeof useEstadoPdf>;
}) {
  const { consulta, accion, revision, editar } = control;
  const ocupado = accion.isPending;
  const estiloRevision = estado.status === "verified" ? "outline" : "default";
  return (
    <article className="space-y-2 border-t pt-3">
      <p className="font-medium">PDF del {formatDate(estado.from)} al {formatDate(estado.to)} · versión {estado.version} · {estatus(estado)}</p>
      {estado.status === "withdrawn" && (
        <p className="break-words">Motivo del retiro · {estado.withdrawalReason || "Consulta el historial del estado."}</p>
      )}
      <Acuse estado={estado} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" disabled={ocupado}
          onClick={() => accion.mutate({ tipo: "descargar", estado })}>Descargar PDF original</Button>
        {estado.deliveredVersion < estado.version && (
          <Button type="button" size="sm" variant="outline" disabled={ocupado}
            onClick={() => accion.mutate({ tipo: "reenviar", estado })}>Reintentar entrega</Button>
        )}
        {estado.status === "received" && (
          <Button type="button" size="sm" variant="outline" disabled={ocupado || !!revision}
            onClick={() => accion.mutate({ tipo: "leer", estado })}>Reintentar lectura</Button>
        )}
        {estado.status !== "verified" && estado.status !== "withdrawn" && (
          <RetirarEstadoPdf cuenta={cuenta} estado={estado} disabled={ocupado || !!revision}
            onRetirado={() => { void consulta.refetch(); }} />
        )}
        {estado.status !== "withdrawn" && revision?.id !== estado.id && (
          <Button type="button" size="sm" variant={estiloRevision} disabled={ocupado || !!revision}
            onClick={() => editar(estado)}>{estado.lectura ? "Revisar lectura" : "Capturar manualmente"}</Button>
        )}
      </div>
      {estado.version > 1 && <HistorialCotejoPdf key={estado.version} cuenta={cuenta.id} id={estado.id} />}
    </article>
  );
}
