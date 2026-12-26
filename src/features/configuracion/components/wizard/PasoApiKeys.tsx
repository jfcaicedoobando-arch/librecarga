/**
 * Paso 2 del wizard FacturApi: capturar y guardar las API keys (sandbox + live).
 * La key se cifra en vault vía RPC `set_facturapi_api_key`; aquí sólo se ve `last4`.
 */
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { CheckCircle2, AlertTriangle, Trash2, Save, Key } from "lucide-react";
import { notifySuccess, notifyError } from "@/lib/ui/appFeedback";
import type { FacturapiAmbiente } from "@/features/configuracion/services/facturapiCredenciales";
import {
  useSetFacturapiApiKey,
  useClearFacturapiApiKey,
} from "@/features/configuracion/hooks/useFacturapiCredenciales";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";

interface KeyRowProps {
  orgId: string;
  ambiente: FacturapiAmbiente;
  last4: string | null;
  label: string;
  prefijo: string;
  activo: boolean;
}

function KeyRow({ orgId, ambiente, last4, label, prefijo, activo }: KeyRowProps) {
  const [valor, setValor] = useState("");
  // UX-07: confirmación antes de borrar la key (rompe el timbrado del ambiente).
  const [confirmarQuitar, setConfirmarQuitar] = useState(false);
  const setKey = useSetFacturapiApiKey(orgId);
  const clearKey = useClearFacturapiApiKey(orgId);
  const cargada = !!last4;
  const saveLabel = ambiente === "sandbox" ? "Guardar llave de Sandbox" : "Guardar llave de Producción";

  const onGuardar = async () => {
    const v = valor.trim();
    if (!v.startsWith(prefijo)) {
      notifyError(undefined, {
        title: `La key de ${label} debe comenzar con ${prefijo}`,
        method: "PasoApiKeys.KeyRow.onGuardar",
      });
      return;
    }
    try {
      await setKey.mutateAsync({ ambiente, apiKey: v });
      setValor("");
      notifySuccess(undefined, { title: `API key (${label}) guardada` });
    } catch {
      /* hook ya notificó */
    }
  };

  const onQuitar = async () => {
    try {
      await clearKey.mutateAsync(ambiente);
      setConfirmarQuitar(false);
    } catch {
      /* hook ya notificó */
    }
  };

  return (
    <div className={`rounded border p-3 space-y-2 ${activo ? "border-primary/50 bg-primary/5" : ""}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="text-body-sm font-medium leading-none flex items-center gap-2 flex-wrap">
          {label}
          {activo && <Badge variant="default" className="text-label">ambiente activo</Badge>}
          {cargada ? (
            <Badge variant="secondary" className="gap-1">
              <CheckCircle2 className="h-3 w-3" /> {prefijo}••••{last4}
            </Badge>
          ) : (
            <Badge variant="outline" className="gap-1">
              <AlertTriangle className="h-3 w-3" /> Vacía
            </Badge>
          )}
        </div>
        {cargada && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setConfirmarQuitar(true)}
            disabled={clearKey.isPending}
            aria-label={`Quitar la ${label}`}
          >
            <Trash2 className="h-3.5 w-3.5 mr-1" /> Quitar
          </Button>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Input
          name={`facturapi_api_key_${ambiente}`}
          type="password"
          autoComplete="off"
          spellCheck={false}
          aria-label={label}
          placeholder={cargada ? "Pega una nueva key para reemplazar" : `${prefijo}…`}
          value={valor}
          onChange={(e) => setValor(e.target.value)}
          className="min-w-40 flex-1 font-mono text-label"
        />
        <Button type="button" onClick={onGuardar} aria-label={saveLabel} disabled={!valor.trim() || setKey.isPending} loading={setKey.isPending}>
          {!setKey.isPending && (
            <>
              <Save className="h-4 w-4 mr-1" /> {saveLabel}
            </>
          )}
        </Button>
      </div>
      <ConfirmActionDialog
        open={confirmarQuitar}
        onOpenChange={(open) => { if (!open && !clearKey.isPending) setConfirmarQuitar(false); }}
        title={`¿Quitar la ${label}?`}
        description="Mientras no cargues una key nueva no podrás timbrar facturas en este ambiente. Esta acción no se puede deshacer."
        confirmLabel="Quitar la key"
        variant="destructive"
        isPending={clearKey.isPending}
        onConfirm={onQuitar}
      />
    </div>
  );
}

interface Props {
  orgId: string;
  ambiente: FacturapiAmbiente;
  sandboxLast4: string | null;
  liveLast4: string | null;
}

export function PasoApiKeys({ orgId, ambiente, sandboxLast4, liveLast4 }: Props) {
  return (
    <div className="space-y-3">
      <Alert>
        <Key className="h-4 w-4" />
        <AlertDescription className="text-label">
          Copia tu <em>Secret key</em> desde el panel de FacturApi
          (<a href="https://docs.facturapi.io/" target="_blank" rel="noreferrer" className="underline">docs.facturapi.io</a>)
          y pégala aquí. La key se cifra en el servidor; sólo verás los últimos 4 dígitos.
          Cada botón aplica la llave a este ambiente al pulsarlo. «Finalizar» guarda el ambiente elegido.
          Sólo necesitas cargar la llave del <strong>ambiente elegido</strong> para avanzar.
        </AlertDescription>
      </Alert>

      <KeyRow
        orgId={orgId}
        ambiente="sandbox"
        last4={sandboxLast4}
        label="API key — Sandbox"
        prefijo="sk_test_"
        activo={ambiente === "sandbox"}
      />
      <KeyRow
        orgId={orgId}
        ambiente="live"
        last4={liveLast4}
        label="API key — Producción"
        prefijo="sk_live_"
        activo={ambiente === "live"}
      />
    </div>
  );
}
