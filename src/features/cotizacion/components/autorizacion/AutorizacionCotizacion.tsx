/**
 * Paso de autorización interna: el comercial la solicita y un administrador
 * o el gerente comercial la autoriza (justificación si el margen queda bajo).
 */
import { useState } from "react";
import { AlertTriangle, CheckCircle2, Send, ShieldCheck } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/shared/Hint";
import { Textarea } from "@/components/ui/textarea";
import { useMargenMinimo } from "@/features/configuracion/hooks/useMargenMinimo";
import { useAutorizacionCotizacion } from "@/features/cotizacion/hooks/useAutorizacionCotizacion";
import { estadoAutorizacion } from "@/features/cotizacion/domain/autorizacionCotizacion";

const MIN_MOTIVO = 10;

interface Props {
  cotizacionId: string;
  estado: string;
  autorizadaAt: string | null;
  solicitadaAt: string | null;
  margenAutorizado: number | null;
  margenActual?: number | null;
  puedeSolicitar: boolean;
  puedeAutorizar: boolean;
  tieneTotal: boolean;
}

function JustificacionMargenBajo({ margenMinimo, motivo, onChange }: {
  margenMinimo: number;
  motivo: string;
  onChange: (value: string) => void;
}) {
  return (
    <Alert variant="warning" role="status" className="basis-full space-y-2">
      <AlertTriangle className="size-4" aria-hidden />
      <AlertDescription className="space-y-2">
        <p className="text-body-sm">
          Margen por debajo del mínimo comercial ({margenMinimo} %). Captura una justificación para autorizar.
        </p>
        <Textarea
          aria-label="Justificación de margen bajo"
          rows={2}
          placeholder={`Explica por qué se autoriza por debajo de ${margenMinimo} % (mín. ${MIN_MOTIVO} caracteres)`}
          value={motivo}
          onChange={(e) => onChange(e.target.value)}
        />
        <p className="text-label text-muted-foreground tabular-nums">
          {motivo.trim().length}/{MIN_MOTIVO} caracteres mínimos
        </p>
      </AlertDescription>
    </Alert>
  );
}

function BotonesAutorizacion({ est, p, margenMinimo, motivoInsuficiente, isPending, onSolicitar, onAutorizar }: {
  est: "sin_solicitar" | "por_autorizar";
  p: Props;
  margenMinimo: number;
  motivoInsuficiente: boolean;
  isPending: boolean;
  onSolicitar: () => void;
  onAutorizar: () => void;
}) {
  return (
    <>
      {est === "sin_solicitar" && p.puedeSolicitar && p.tieneTotal && !p.puedeAutorizar && (
        <Button size="sm" variant="outline" loading={isPending} onClick={onSolicitar}>
          <Send className="size-3.5 mr-1.5" aria-hidden />
          Solicitar autorización
        </Button>
      )}
      {p.puedeAutorizar && p.tieneTotal && (
        <Hint label={motivoInsuficiente ? `Captura al menos ${MIN_MOTIVO} caracteres de justificación` : `Mínimo configurado: ${margenMinimo}%`}>
          <span className="inline-flex" tabIndex={motivoInsuficiente ? 0 : undefined}>
            <Button size="sm" loading={isPending} disabled={motivoInsuficiente} onClick={onAutorizar}>
              <ShieldCheck className="size-3.5 mr-1.5" aria-hidden />
              Autorizar
            </Button>
          </span>
        </Hint>
      )}
    </>
  );
}

export function AutorizacionCotizacion(p: Props) {
  const m = useAutorizacionCotizacion();
  const margenMinimo = useMargenMinimo();
  const [motivo, setMotivo] = useState("");
  const [forzarMotivo, setForzarMotivo] = useState(false);

  const est = estadoAutorizacion({
    estado: p.estado,
    autorizada_at: p.autorizadaAt,
    autorizacion_solicitada_at: p.solicitadaAt,
  });
  if (est === "no_aplica") return null;

  if (est === "autorizada") {
    return (
      <Badge variant="success" className="gap-1">
        <CheckCircle2 className="size-3.5" aria-hidden />
        Autorizada{p.margenAutorizado != null ? ` · margen ${p.margenAutorizado} %` : ""}
      </Badge>
    );
  }

  const margenBajoMinimo = p.margenActual != null && Number.isFinite(p.margenActual) && p.margenActual < margenMinimo;
  const requiereMotivo = forzarMotivo || margenBajoMinimo;
  const motivoLimpio = motivo.trim();
  const motivoInsuficiente = requiereMotivo && motivoLimpio.length < MIN_MOTIVO;

  const autorizar = () => {
    m.mutate(
      { tipo: "autorizar", id: p.cotizacionId, motivo: motivoLimpio || null },
      {
        onError: (e) => {
          if (String((e as { message?: string }).message ?? "").includes("LC_COT_MARGEN_BAJO_MINIMO")) {
            setForzarMotivo(true);
          }
        },
      },
    );
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Badge variant={est === "por_autorizar" ? "warning" : "neutral"}>
        {est === "por_autorizar" ? "Por autorizar" : "Sin autorizar"}
      </Badge>
      <BotonesAutorizacion
        est={est}
        p={p}
        margenMinimo={margenMinimo}
        motivoInsuficiente={motivoInsuficiente}
        isPending={m.isPending}
        onSolicitar={() => m.mutate({ tipo: "solicitar", id: p.cotizacionId })}
        onAutorizar={autorizar}
      />
      {requiereMotivo && p.puedeAutorizar && (
        <JustificacionMargenBajo margenMinimo={margenMinimo} motivo={motivo} onChange={setMotivo} />
      )}
    </div>
  );
}
