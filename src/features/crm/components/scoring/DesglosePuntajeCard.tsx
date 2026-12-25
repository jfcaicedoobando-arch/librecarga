/** Tarjeta de ficha: letra, puntaje y cuántos puntos dio cada criterio. */
import { Gauge } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { usePuntajeDetalle } from "@/features/crm/hooks/useScoringCrm";
import { usePropiedadesCrm, useValoresCrm } from "@/features/crm/hooks/usePropiedadesCrm";
import { ajustarPuntajeVolumenVacio, type ObjetoPuntaje } from "@/features/crm/services/scoring/scoringCrm";
import { InsigniaPuntaje } from "./InsigniaPuntaje";

interface Props { objeto: ObjetoPuntaje; registroId: string }

function usePuntajeAjustado(objeto: ObjetoPuntaje, registroId: string) {
  const q = usePuntajeDetalle(objeto, registroId);
  const { data: propsEmpresa } = usePropiedadesCrm("empresa");
  const { data: valores } = useValoresCrm(objeto === "empresa" ? registroId : "");
  const base = q.isLoading || q.isError ? undefined : q.data;
  const propVolumen = objeto === "empresa"
    ? propsEmpresa?.find((p) => p.clave === "volumen_importacion_usd")
    : undefined;
  const valorVolumen = propVolumen
    ? valores?.find((v) => v.propiedad_id === propVolumen.id)?.valor_numero ?? null
    : undefined;
  const resultado = base && propVolumen ? ajustarPuntajeVolumenVacio(base, valorVolumen) : base;
  return { ...q, resultado };
}

export function DesglosePuntajeCard({ objeto, registroId }: Props) {
  const { resultado, isLoading, isError, refetch } = usePuntajeAjustado(objeto, registroId);
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="flex items-center gap-2 text-subsection"><Gauge className="size-4 text-accent" /> Puntaje</CardTitle>
        {resultado && <InsigniaPuntaje letra={resultado.letra} puntaje={resultado.puntaje} />}
      </CardHeader>
      <CardContent className="space-y-1 text-body-sm">
        {isLoading && <EmptyStateInline loading message="Calculando…" density="compact" />}
        {isError && <ErrorStateInline message="No se pudo calcular el puntaje." onRetry={() => void refetch()} />}
        {resultado?.cerrada && <EmptyStateInline message="Las oportunidades cerradas no se califican." density="compact" />}
        {resultado && !resultado.cerrada && resultado.desglose.length === 0 && (
          <EmptyStateInline message="Aún no hay criterios configurados." density="compact" />
        )}
        {resultado && !resultado.cerrada && resultado.desglose.map((c) => (
          <div key={c.criterio} className="flex justify-between gap-2">
            <span>{c.criterio}</span>
            <span className={c.puntos === 0 ? "text-muted-foreground" : "tabular-nums"}>
              {c.puntos === 0 ? `Sin capturar o sin cumplir (0 de ${c.maximo})` : `${c.puntos} de ${c.maximo}`}
            </span>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
