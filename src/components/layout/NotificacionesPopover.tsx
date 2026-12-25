import { useId, useRef, useState } from "react";
import { PaginacionAvisos } from "@/components/shared/PaginacionAvisos";
import { Bell, Check } from "lucide-react";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatFechaHoraCorta } from "@/lib/formatters";
import {
  useNotificacionesInternas,
  type NotificacionInterna,
} from "@/features/notificaciones/hooks/useNotificacionesInternas";
import { formatNotificacionMensaje } from "@/features/notificaciones/domain/formatNotificacionMensaje";

export function NotificacionesPopover() {
  const headingId = useId();
  const headerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [avisoAbierto, setAvisoAbierto] = useState<string | null>(null);
  const {
    notificaciones, pagina = -1, setPagina, isSuccess, isError, isFetching, refetch, noLeidas,
    marcarLeida, marcarTodasLeidas, marcandoTodasLeidas,
  } = useNotificacionesInternas(open);

  const handleToggleAviso = (n: NotificacionInterna) => {
    // En la vista de pendientes, marcar al abrir quitaría el texto que se está leyendo.
    if (!n.leida && (pagina < 0 || avisoAbierto === n.id)) marcarLeida(n.id);
    setAvisoAbierto((prev) => prev === n.id ? null : n.id);
  };

  const handleNavigateLink = (n: NotificacionInterna) => {
    if (!n.leida) marcarLeida(n.id);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip delayDuration={300}>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="relative min-h-11 min-w-11 md:h-8 md:w-8 md:min-h-0 md:min-w-0"
              aria-label={noLeidas > 0 ? `Notificaciones, ${noLeidas} sin leer` : "Notificaciones"}
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              {noLeidas > 0 && (
                <Badge
                  variant="destructive"
                  aria-hidden="true"
                  className="absolute top-1 right-1 md:-top-1 md:-right-1 h-4 min-w-4 px-1 text-2xs font-semibold leading-none flex items-center justify-center rounded-full tabular-nums"
                >
                  {noLeidas > 9 ? "9+" : noLeidas}
                </Badge>
              )}
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="text-label">
          Notificaciones
        </TooltipContent>
      </Tooltip>

      <PopoverContent
        align="end"
        collisionPadding={12}
        className="flex max-h-[min(28rem,calc(100dvh-5rem))] w-[min(22rem,calc(100vw-24px))] flex-col overflow-hidden p-0"
        aria-labelledby={headingId}
        onOpenAutoFocus={(event) => {
          if (!headerRef.current) return;
          event.preventDefault();
          headerRef.current.focus();
        }}
      >
        <div ref={headerRef} tabIndex={-1} className="shrink-0 border-b px-3 py-2 focus:outline-hidden">
          <SectionHeading
            as="h3"
            id={headingId}
            variant="subsection"
            actions={
              noLeidas > 0 || marcandoTodasLeidas ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-11 px-3 md:h-6 md:px-2 text-label"
                  onClick={() => marcarTodasLeidas()}
                  loading={marcandoTodasLeidas}
                >
                  {!marcandoTodasLeidas && <Check className="mr-1 h-3 w-3" aria-hidden="true" />}
                  {marcandoTodasLeidas ? "Marcando como leídas…" : "Marcar todas como leídas"}
                </Button>
              ) : undefined
            }
          >
            Notificaciones
          </SectionHeading>
        </div>
        <PaginacionAvisos pagina={pagina} setPagina={setPagina} noLeidas={noLeidas} />
        <div key={pagina} className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2">
          {isError && (
            <ErrorStateInline
              title="No pudimos cargar las notificaciones"
              message="Reintenta para actualizar la bandeja."
              onRetry={() => void refetch()}
              retrying={isFetching}
            />
          )}
          {!isSuccess && !isError && (
            <div role="status"><EmptyStateInline loading message="Cargando notificaciones…" /></div>
          )}
          {isSuccess && notificaciones.length === 0 && (
            <EmptyStateInline icon={Bell} message="Sin notificaciones" className="py-8" />
          )}
          {notificaciones.length > 0 && (
            <ul className="divide-y">
              {notificaciones.map((n) => {
                const itemClass = `block w-full min-h-[44px] text-left px-3 py-2.5 hover:bg-muted/60 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${
                  !n.leida ? "bg-accent/10" : ""
                }`;
                const itemContent = (
                  <div className="flex items-start gap-2">
                    {!n.leida && (
                      <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="text-label font-medium truncate">
                        {!n.leida && <span className="sr-only">No leída. </span>}
                        {n.titulo}
                      </div>
                      <div id={`${headingId}-aviso-${n.id}`}
                        className={`text-label text-muted-foreground whitespace-pre-line ${avisoAbierto === n.id ? "" : "line-clamp-2"}`}>
                        {formatNotificacionMensaje(n.mensaje)}
                      </div>
                      {!n.enlace && (
                        <span className="text-label text-primary">
                          {avisoAbierto === n.id ? "Contraer mensaje" : "Leer mensaje completo"}
                        </span>
                      )}
                      <div className="text-2xs text-muted-foreground mt-0.5">
                        {formatFechaHoraCorta(n.created_at)}
                      </div>
                    </div>
                  </div>
                );
                return (
                  <li key={n.id}>
                    {n.enlace ? (
                      <Link
                        to={n.enlace}
                        onClick={() => handleNavigateLink(n)}
                        className={itemClass}
                      >
                        {itemContent}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleToggleAviso(n)}
                        aria-expanded={avisoAbierto === n.id}
                        aria-controls={`${headingId}-aviso-${n.id}`}
                        className={itemClass}
                      >
                        {itemContent}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
