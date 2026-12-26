/**
 * Margen esperado de la oportunidad y su autorización de gerencia
 * (mapeo del CRM comercial Hunter). La escritura pasa por la RPC
 * `crm_autorizar_margen`, que valida SoD en base de datos.
 */
import { useState } from "react";
import { AlertTriangle, ShieldCheck } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Hint } from "@/components/shared/Hint";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useMargenMinimo } from "@/features/configuracion/hooks/useMargenMinimo";
import { useAutorizarMargen } from "@/features/crm/hooks/useAutorizarMargen";
import { usePermissions } from "@/hooks/shared";
import { formatFechaHora } from "@/lib/formatters/dates";

interface Props {
  oportunidadId: string;
  margenPct: number | null;
  autorizadoAt: string | null;
  riesgos: string | null;
}

const AUTORIZADORES = ["super_admin", "admin_org", "admin", "gerente_comercial"];

function EstadoMargenBadge({ autorizadoAt, bajoMinimo }: { autorizadoAt: string | null; bajoMinimo: boolean }) {
  if (autorizadoAt) {
    return (
      <Badge variant="success" className="gap-1">
        <ShieldCheck className="size-3.5" aria-hidden />
        Autorizado {formatFechaHora(autorizadoAt)}
      </Badge>
    );
  }
  return (
    <Badge variant={bajoMinimo ? "warning" : "neutral"}>
      {bajoMinimo ? "Bajo mínimo · Sin autorizar" : "Sin autorizar"}
    </Badge>
  );
}

export function MargenAutorizacionCard({ oportunidadId, margenPct, autorizadoAt, riesgos }: Props) {
  const { role } = usePermissions();
  const puedeAutorizar = AUTORIZADORES.includes(String(role ?? ""));
  const margenMinimo = useMargenMinimo();
  const autorizar = useAutorizarMargen();
  const [valor, setValor] = useState<string>(margenPct != null ? String(margenPct) : "");

  const numero = Number(valor);
  const esNumeroValido = valor.trim() !== "" && Number.isFinite(numero) && numero >= 0 && numero <= 100;
  const bajoMinimo = esNumeroValido && numero < margenMinimo;

  const handleAutorizar = () => {
    if (!esNumeroValido) return;
    autorizar.mutate({ oportunidadId, margenPct: Math.max(0, Math.min(100, numero)) });
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-base">Margen y riesgo</CardTitle>
        <EstadoMargenBadge autorizadoAt={autorizadoAt} bajoMinimo={bajoMinimo} />
      </CardHeader>
      <CardContent className="space-y-3 text-body">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div className="space-y-1">
            <Label htmlFor="margen-autorizar">Margen esperado (%)</Label>
            <Input
              id="margen-autorizar"
              type="number"
              min={0}
              max={100}
              step="0.1"
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              disabled={!puedeAutorizar || autorizar.isPending}
              aria-describedby="margen-minimo-hint"
            />
          </div>
          <p id="margen-minimo-hint" className="text-body-sm text-muted-foreground sm:pb-2 tabular-nums">
            Mínimo comercial: <span className="font-medium text-foreground">{margenMinimo}%</span>
          </p>
          {puedeAutorizar && (
            <Hint label={!esNumeroValido ? "Captura un porcentaje válido entre 0 y 100" : undefined}>
              <span className="inline-flex w-full sm:w-auto" tabIndex={!esNumeroValido ? 0 : undefined}>
                <Button
                  size="sm"
                  variant={bajoMinimo ? "outline" : "default"}
                  className="w-full sm:w-auto"
                  disabled={!esNumeroValido}
                  onClick={handleAutorizar}
                  loading={autorizar.isPending}
                >
                  <ShieldCheck className="size-4 mr-1" aria-hidden />
                  {autorizadoAt ? "Actualizar autorización" : "Autorizar margen"}
                </Button>
              </span>
            </Hint>
          )}
        </div>

        {bajoMinimo && (
          <Alert variant="warning">
            <AlertTriangle className="size-4" aria-hidden />
            <AlertDescription>
              El margen ({numero}%) está por debajo del mínimo configurado ({margenMinimo}%).
            </AlertDescription>
          </Alert>
        )}

        <div>
          <div className="text-muted-foreground text-body-sm">Riesgos / objeciones</div>
          {riesgos || "—"}
        </div>
      </CardContent>
    </Card>
  );
}
