/**
 * Archivos y capturas de una Solicitud a Pricing. Los ve quien solicita y
 * quien responde (misma organización); se puede adjuntar mientras no esté cancelada.
 */
import { useRef, useSyncExternalStore } from "react";
import { getSessionCacheGeneration, subscribeSessionCacheGeneration } from "@/lib/auth/sessionCacheRegistry";
import { AlertTriangle, CheckCircle2, FileText } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { Hint } from "@/components/shared/Hint";
import { useAdjuntosSolicitudPricing, useUrlAdjuntoPricing } from "@/features/crm/hooks/useAdjuntosSolicitudPricing";
import type { AdjuntoPricing } from "@/features/crm/services/pricing/adjuntosPricing";
import { SelectorAdjuntos } from "./SelectorAdjuntos";
import { SelectorMsdsPricing } from "./SelectorMsdsPricing";
import { esMsdsPricing, faltaMsdsPricing } from "@/features/crm/services/pricing/msdsPricing";
import { formatNumber } from "@/lib/formatters";

interface Props { organizationId: string; solicitudId: string; puedeAdjuntar: boolean; peligrosa?: boolean }

const kb = (b: number) => (b >= 1024 * 1024 ? `${formatNumber(b / 1024 / 1024, { decimals: 1 })} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

const ESTILO_ADJUNTO = "flex w-36 flex-col gap-1 rounded-md border border-border p-2 text-label";

function Miniatura({ a }: { a: AdjuntoPricing }) {
  const { data: url, isFetching, isPending, refetch } = useUrlAdjuntoPricing(a.path);
  const preparando = isFetching || isPending;
  const esMsds = esMsdsPricing(a.nombre);
  if (!url) return (
    <div className={ESTILO_ADJUNTO}>
      <div className="flex items-start justify-between gap-1">
        <span className="break-words font-medium text-foreground">{a.nombre}</span>
        {esMsds && <Badge variant="info" className="shrink-0">MSDS</Badge>}
      </div>
      <span className="text-muted-foreground">{kb(a.tamano)}</span>
      {preparando ? <p role="status">Preparando enlace…</p> : (
        <>
          <p>No se pudo preparar el enlace.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void refetch()} aria-label={`Reintentar enlace de ${a.nombre}`}>
            Reintentar enlace
          </Button>
        </>
      )}
    </div>
  );
  return (
    <Hint label={a.nombre}>
      <a href={url} target="_blank" rel="noreferrer" aria-label={a.nombre}
        className={`${ESTILO_ADJUNTO} hover:bg-muted`}>
        {a.esImagen
          ? <img src={url} alt={a.nombre} width={144} height={96} decoding="async" className="h-24 w-full rounded object-cover" loading="lazy" />
          : <div className="relative flex h-24 items-center justify-center rounded bg-muted">
              <FileText className="h-8 w-8 text-muted-foreground" />
              {esMsds && <Badge variant="info" className="absolute top-1.5 right-1.5">MSDS</Badge>}
            </div>}
        <span className="truncate font-medium text-foreground">{a.nombre}</span>
        <span className="text-muted-foreground">{kb(a.tamano)}</span>
      </a>
    </Hint>
  );
}

function MsdsEstadoAlert({ isLoading, faltaMsds }: { isLoading: boolean; faltaMsds: boolean }) {
  const variant = isLoading ? "info" : faltaMsds ? "destructive" : "success";
  const title = isLoading
    ? "Consultando hoja de seguridad (MSDS)…"
    : faltaMsds
      ? "Carga peligrosa: falta hoja de seguridad (MSDS)"
      : "Hoja de seguridad (MSDS) adjunta";
  const description = isLoading
    ? "Verificando archivos MSDS-*.pdf en la solicitud…"
    : faltaMsds
      ? "Adjunta un PDF (máx. 10 MB); el nombre se valida/guarda con prefijo obligatorio MSDS-*.pdf. No se puede enviar a Pricing sin ella."
      : "Requisito MSDS-*.pdf cumplido para envío de mercancía peligrosa.";
  return (
    <Alert variant={variant} role="status">
      {faltaMsds ? <AlertTriangle className="size-4" /> : <CheckCircle2 className="size-4" />}
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="text-body-sm">{description}</AlertDescription>
    </Alert>
  );
}

export function AdjuntosSolicitudPricing(props: Props) {
  const generacion = useSyncExternalStore(subscribeSessionCacheGeneration, getSessionCacheGeneration, getSessionCacheGeneration);
  const identidad = JSON.stringify([props.organizationId, props.solicitudId, props.puedeAdjuntar, generacion]);
  return <AdjuntosDeSolicitud key={identidad} {...props} />;
}

type PropsLote = Pick<ReturnType<typeof useAdjuntosSolicitudPricing>, "subir" | "pendientes" | "quitarPendiente">;

function SelectorLote({ subir, pendientes, quitarPendiente, peligrosa }: PropsLote & Pick<Props, "peligrosa">) {
  const enCurso = useRef(false);
  const enviar = (archivos: File[]) => {
    if (enCurso.current || !archivos.length) return;
    enCurso.current = true;
    subir.mutate(archivos, { onSettled: () => { enCurso.current = false; } });
  };
  if (!pendientes.length) return <>
    {peligrosa && <SelectorMsdsPricing disabled={subir.isPending} onArchivo={(f) => enviar([f])} />}
    <SelectorAdjuntos disabled={subir.isPending} onArchivos={enviar} />
  </>;
  return (
    <div className="space-y-2">
      <p role="status" className="text-body-sm">Archivos pendientes de subir ({pendientes.length})</p>
      <ul>{pendientes.map((archivo, i) => (
        <li className="flex items-center justify-between gap-2" key={i}>
          <span className="min-w-0 break-all text-body-sm">{archivo.name}</span>
          <Button type="button" variant="ghost" size="sm" aria-label={`Quitar ${archivo.name}`}
            disabled={subir.isPending} onClick={() => quitarPendiente(i)}>Quitar</Button>
        </li>
      ))}</ul>
      <Button type="button" variant="outline" disabled={subir.isPending}
        onClick={() => enviar(pendientes)}>Reintentar pendientes</Button>
    </div>
  );
}

function AdjuntosDeSolicitud({ organizationId, solicitudId, puedeAdjuntar, peligrosa }: Props) {
  const { adjuntos, isLoading, isFetching, refetch, error, subir, pendientes = [], quitarPendiente } = useAdjuntosSolicitudPricing(organizationId, solicitudId);
  const faltaMsds = peligrosa ? faltaMsdsPricing(true, adjuntos.map((a) => a.nombre)) : false;

  return (
    <Card>
      <CardHeader className="pb-3"><CardTitle>Archivos adjuntos</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {peligrosa && (
          <div className="space-y-2">
            {error ? <p role="status">No se pudo verificar la hoja de seguridad (MSDS).</p>
              : <MsdsEstadoAlert isLoading={isLoading || isFetching} faltaMsds={faltaMsds} />}
          </div>
        )}
        {puedeAdjuntar && <SelectorLote peligrosa={peligrosa} subir={subir} pendientes={pendientes} quitarPendiente={quitarPendiente} />}
        {subir.isPending && <p className="text-body text-muted-foreground">Subiendo…</p>}
        {isLoading && <p role="status" className="text-body text-muted-foreground">Cargando archivos adjuntos…</p>}
        {error && <ErrorStateInline title="No se pudieron cargar los archivos" message="Reintenta para consultar los archivos adjuntos."
          onRetry={() => void refetch()} retrying={isFetching} />}
        {!isLoading && !error && adjuntos.length === 0 && <p className="text-body text-muted-foreground">Sin archivos adjuntos.</p>}
        <div className="flex flex-wrap gap-3">{adjuntos.map((a) => <Miniatura key={a.path} a={a} />)}</div>
      </CardContent>
    </Card>
  );
}
