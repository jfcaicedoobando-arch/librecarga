import { useId, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ExternalLink, Copy, Check, AlertCircle, Lightbulb } from "lucide-react";
import { useNavieras } from "@/features/catalogos/hooks/useNavieras";
import { resolverTrackingCarrier, type TrackingCarrier } from "@/features/embarques/domain/trackingCarrier";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";

/**
 * Copia texto al portapapeles con fallback para entornos donde la Clipboard API
 * está bloqueada por Permissions-Policy (ej. iframes de preview). Cae a un
 * <textarea> temporal + document.execCommand("copy") que sí funciona.
 */
async function copyTextWithFallback(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Cae al fallback.
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "0";
    ta.style.left = "0";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}


interface Props {
  modo: string;
  naviera: string | null;
  aerolinea: string | null;
  blMaster: string | null;
  mawb: string | null;
}

/**
 * Tarjeta de acciones rápidas para consultar tracking en la web de la naviera/aerolínea.
 * - Botón para abrir la URL de tracking de la naviera (catálogo en tabla `navieras`).
 * - Botón para copiar el BL Master / MAWB al portapapeles.
 */
function motivoTracking(
  carrier: TrackingCarrier,
  { isLoading, isError }: { isLoading: boolean; isError: boolean },
): string {
  if (!carrier.referencia) return `Captura el ${carrier.refLabel} en Resumen.`;
  if (!carrier.carrier && !carrier.esMaritimo) return "Captura la aerolínea en Resumen para consultar su sitio web.";
  if (!carrier.esMaritimo) return "Consulta el sitio de la aerolínea con este MAWB.";
  if (!carrier.carrier) return "Captura la naviera en Resumen para habilitar el enlace.";
  if (isLoading) return "Consultando el enlace de tracking de la naviera…";
  if (isError) return "No se pudo consultar el enlace de tracking.";
  return "La naviera no tiene un enlace de tracking configurado. Pídele al administrador que lo agregue en Configuración › Navieras.";
}

function resolveTrackingUrl(
  navieras: Array<{ name: string; code: string; tracking_url_template: string | null }>,
  naviera: string | null,
  referencia: string | null,
  esMaritimo: boolean,
): string | null {
  if (!esMaritimo || !naviera || !referencia) return null;
  const row = navieras.find((n) => n.name === naviera || n.code === naviera);
  const template = row?.tracking_url_template ?? null;
  if (!template) return null;
  return template.replace("{BL}", encodeURIComponent(referencia.trim()));
}

function AbrirTracking({ esMaritimo, trackingUrl, carrier, motivoId }: {
  esMaritimo: boolean; trackingUrl: string | null; carrier: string | null; motivoId: string;
}) {
  if (!esMaritimo && !trackingUrl) return null;
  return (
    <Button size="sm" disabled={!trackingUrl} aria-describedby={!trackingUrl ? motivoId : undefined}
      onClick={() => trackingUrl && window.open(trackingUrl, "_blank", "noopener,noreferrer")}>
      <ExternalLink className="h-4 w-4 mr-1" />
      Abrir tracking de {carrier ?? (esMaritimo ? "naviera" : "aerolínea")}
    </Button>
  );
}

export function TrackingNavieraActions(props: Props) {
  const { data: navieras = [], isLoading, isError, refetch, isFetching } = useNavieras();
  const [copied, setCopied] = useState(false);
  const motivoId = useId();

  // v13.823.366 — Terrestre no tiene consulta web de transportista: antes caía
  // por accidente en el copy aéreo ("Captura la aerolínea y el MAWB").
  const info = resolverTrackingCarrier(props);
  // Sin transportista aplicable (Terrestre): el seguimiento es manual.
  if (!info) return null;
  const { esMaritimo, carrier, referencia, refLabel } = info;
  const trackingUrl = resolveTrackingUrl(navieras, props.naviera, referencia, esMaritimo);

  const handleCopy = async () => {
    if (!referencia) return;
    const texto = referencia.trim();
    const ok = await copyTextWithFallback(texto);
    if (ok) {
      setCopied(true);
      notifySuccess(undefined, { title: `${refLabel} copiado`, description: texto });
      setTimeout(() => setCopied(false), 2000);
    } else {
      notifyError(undefined, {
        title: "No se pudo copiar",
        description: `Copia manualmente: ${texto}`,
        method: "TRACKING_COPY_BL",
      });
    }
  };

  if (!carrier && !referencia) {
    const captura = info.capturaFaltante;
    return (
      <Alert variant="warning">
        <AlertCircle className="h-4 w-4" />
        <AlertDescription>
          Captura la {captura} en el tab Resumen para habilitar las consultas de tracking.
        </AlertDescription>
      </Alert>
    );
  }

  const carrierLabel = carrier ?? (esMaritimo ? "la naviera" : "la aerolínea");
  const referenciaDisplay = referencia ?? "—";
  const copyLabel = copied ? "Copiado" : `Copiar ${refLabel}`;
  const CopyIcon = copied ? Check : Copy;

  return (
    <Card>
      <CardContent className="pt-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="text-body">
            <div className="font-medium">Consultar tracking en {carrierLabel}</div>
            <div className="text-body-sm text-muted-foreground">
              {refLabel}: <span className="font-mono">{referenciaDisplay}</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={handleCopy} disabled={!referencia}
              aria-describedby={!referencia ? motivoId : undefined}>
              <CopyIcon className="h-4 w-4 mr-1" />
              {copyLabel}
            </Button>
            <AbrirTracking esMaritimo={esMaritimo} trackingUrl={trackingUrl} carrier={carrier} motivoId={motivoId} />
          </div>
        </div>
        {!trackingUrl && <div id={motivoId} className="flex flex-wrap items-center gap-2 text-body-sm text-muted-foreground">
          <span>{motivoTracking(info, { isLoading, isError })}</span>
          {isError && (
            <Button size="sm" variant="outline" className="min-h-11 sm:min-h-8" disabled={isFetching} onClick={() => void refetch()}>
              Reintentar
            </Button>
          )}
        </div>}
        <p className="flex items-start gap-1.5 text-body-sm text-muted-foreground">
          <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            Pega el {refLabel} en la página de {esMaritimo ? "la naviera" : "la aerolínea"}, copia el último evento, regresa y regístralo
            con el botón "Registrar Evento" (permite Actualizar ETA o Registrar llegada real). Actualiza el tracking al menos cada 7 días y siempre
            48&nbsp;h antes del arribo.
          </span>
        </p>

      </CardContent>
    </Card>
  );
}
