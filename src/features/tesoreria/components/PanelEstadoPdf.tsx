import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { bancoPdf, periodoPdf, terminacionPdf, type CuentaPdf } from "../domain/estadoPdf";
import { useEstadoPdf } from "../hooks/useEstadoPdf";
import type { EstadoPdf } from "../services/estadoPdf";
import { EditorEstadoPdf } from "./EditorEstadoPdf";

const causas: Record<string, string> = {
  LC_BANK_ACCOUNT: "Pide al despacho revisar la cuenta y la moneda en LibrePaq.",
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
  return (
    <div className="space-y-1">
      <p>{deliveredVersion > 0
        ? "PDF recibido por el despacho · versión " + deliveredVersion
        : "PDF guardado en LibreCarga · entrega al despacho pendiente"}</p>
      {pendiente && deliveredVersion > 0 && <p>Entrega de la versión {version} pendiente.</p>}
      {pendiente && reason && <p role="alert">{causas[reason] ?? "Revisa el enlace con LibrePaq antes de reintentar."}</p>}
    </div>
  );
}

function estatus(estado: EstadoPdf) {
  if (estado.status === "verified") return estado.lectura?.lines.length === 0
    ? "Cifras comprobadas · sin movimientos" : "Cifras comprobadas";
  return estado.status === "review" ? "Lectura por revisar" : "Lectura pendiente";
}

function SubirPdf({ mes, bloqueado, cargar }: {
  mes: string;
  bloqueado: boolean;
  cargar: (archivo: File, desde: string, hasta: string) => void;
}) {
  const periodo = periodoPdf(mes);
  const [desde, iniciar] = useState(periodo.from);
  const [hasta, terminar] = useState(periodo.to);
  const valido = desde >= periodo.from && hasta <= periodo.to && desde <= hasta;
  const [pdf, elegir] = useState<File>();
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="max-w-full">
        Inicio del periodo
        <Input aria-label="Inicio del periodo" type="date" value={desde} min={periodo.from} max={periodo.to}
          disabled={bloqueado} onChange={(e) => iniciar(e.currentTarget.value)} />
      </label>
      <label>
        Fin del periodo
        <Input aria-label="Fin del periodo" type="date" value={hasta} min={desde} max={periodo.to}
          disabled={bloqueado} onChange={(e) => terminar(e.currentTarget.value)} />
      </label>
      <label className="max-w-full">
        Seleccionar PDF del banco (máximo 10 MB)
        <Input aria-label="Seleccionar PDF del banco (máximo 10 MB)" type="file" accept="application/pdf,.pdf" disabled={bloqueado}
          onChange={(e) => elegir(e.currentTarget.files?.[0])} />
      </label>
      {!valido && <p role="alert">Elige fechas del mes seleccionado en orden cronológico.</p>}
      <Button type="button" disabled={bloqueado || !pdf || !valido} onClick={() => pdf && cargar(pdf, desde, hasta)}>
        Guardar y compartir PDF
      </Button>
    </div>
  );
}

function admitePdf(cuenta: CuentaPdf) {
  return bancoPdf(cuenta.banco) && ["MXN", "USD"].includes(cuenta.moneda) && terminacionPdf(cuenta).length === 4;
}

export function PanelEstadoPdf({ cuenta, mes }: { cuenta: CuentaPdf; mes: string }) {
  if (!admitePdf(cuenta))
    return <p>Para leer PDF revisa el banco, la moneda y el número de cuenta. Admite BBVA y Banco BASE en MXN y USD.</p>;
  return <ListaPdf cuenta={cuenta} mes={mes} />;
}

function ListaPdf({ cuenta, mes }: { cuenta: CuentaPdf; mes: string }) {
  const { consulta, accion, revision, editar, leyendo, aviso } = useEstadoPdf(cuenta, mes);
  const lista = consulta.data ?? [];
  const ocupado = accion.isPending;
  const obsoleto = !!revision && lista.find((e) => e.id === revision.id)?.version !== revision.version;

  return (
    <section className="space-y-3 rounded-md border bg-card p-3 text-body-sm" aria-label="PDF del estado bancario">
      <div className="space-y-1">
        <h3 className="font-medium">{cuenta.banco} · terminación {terminacionPdf(cuenta)} · {cuenta.moneda} · {mes}</h3>
        <p>El PDF se comparte automáticamente con el despacho en LibrePaq, incluso con los envíos contables en pausa.
          La IA leerá los movimientos para que puedas revisarlos. El proveedor de IA puede conservar el documento.</p>
        <p>Antes de cargar, verifica la cuenta y las fechas impresas en el PDF.</p>
      </div>
      {consulta.isLoading && <p role="status">Buscando PDF del periodo…</p>}
      {consulta.isError && <p role="alert">No se pudo consultar la lista. Revisa tu conexión y actualiza.</p>}
      {consulta.isSuccess && lista.length === 0 && <p>Sin PDF para esta cuenta y periodo.</p>}
      <SubirPdf key={lista.length} mes={mes} bloqueado={ocupado || !!revision || !consulta.isSuccess}
        cargar={(archivo, desde, hasta) => accion.mutate({ tipo: "cargar", archivo, desde, hasta })} />
      <Button type="button" variant="ghost" size="sm" disabled={ocupado || consulta.isFetching}
        onClick={() => void consulta.refetch()}>Actualizar lista</Button>
      {ocupado && <p role="status">{leyendo ? "Lectura con IA en curso…" : "Procesando solicitud…"}</p>}
      {aviso && <p role={accion.isError ? "alert" : "status"}>{aviso}</p>}
      {lista.map((estado) => (
        <article key={estado.id} className="space-y-2 border-t pt-3">
          <p className="font-medium">PDF del {estado.from} al {estado.to} · versión {estado.version} · {estatus(estado)}</p>
          <Entrega estado={estado} />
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
            {revision?.id !== estado.id && (
              <Button type="button" size="sm" disabled={ocupado || !!revision}
                onClick={() => editar(estado)}>{estado.lectura ? "Revisar lectura" : "Capturar manualmente"}</Button>
            )}
          </div>
        </article>
      ))}
      {revision && (
        <EditorEstadoPdf key={revision.id + ":" + revision.version} estado={revision} cuenta={cuenta}
          ocupado={ocupado} obsoleto={obsoleto} cerrar={() => editar(null)}
          guardar={(lectura) => accion.mutate({ tipo: "guardar", estado: revision, lectura })} />
      )}
    </section>
  );
}
