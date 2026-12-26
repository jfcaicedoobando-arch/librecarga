import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MonthPickerMx } from "@/components/ui/month-picker-mx";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { useDiaNegocio } from "@/hooks/shared/useDiaNegocio";
import { getErrorMessage } from "@/lib/errors";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { finDeMes, useCertificarCorteCxc } from "../hooks/useCortesCxc";

function VistaPreviaCxc({ fecha, hoy, preview }: {
  fecha: string; hoy: string; preview: ReturnType<typeof useCertificarCorteCxc>["preview"];
}) {
  if (!fecha) return null;
  if (fecha >= hoy) return <p role="status">Selecciona un mes terminado.</p>;
  if (preview.isFetching) return <p role="status">Calculando saldo al corte…</p>;
  if (preview.isError) {
    return (
      <ErrorStateInline
        title="No se pudo calcular el saldo al corte"
        message={getErrorMessage(preview.error)}
        onRetry={() => void preview.refetch()}
        retrying={preview.isFetching}
      />
    );
  }
  if (!preview.isSuccess) return null;
  const totales = new Map<string, number>();
  for (const fila of preview.data.filas) {
    totales.set(fila.moneda, (totales.get(fila.moneda) ?? 0) + fila.saldo);
  }
  return <div role="status" className="text-body-sm space-y-1">
    <p><span className="tabular-nums">{preview.data.filas.length}</span> facturas con saldo al <span className="tabular-nums">{formatDate(fecha)}</span>.</p>
    <ul className="tabular-nums font-medium">{[...totales].map(([moneda, saldo]) => <li key={moneda}>{formatCurrency(saldo, moneda)}</li>)}</ul>
    {preview.data.filas.length > 0 && <details>
      <summary className="min-h-11 cursor-pointer rounded-sm py-2 text-primary hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring md:min-h-0 md:py-0">Ver saldo por factura</summary>
      <ul className="mt-2 max-h-60 overflow-y-auto overscroll-contain tabular-nums space-y-0.5">
        {preview.data.filas.map((fila) => (
          <li key={fila.id}>{fila.folio} · {fila.contraparte} · {formatCurrency(fila.saldo, fila.moneda)}</li>
        ))}
      </ul>
    </details>}
  </div>;
}

function puedeCertificarCorte(args: {
  isPending: boolean;
  evidencia: string;
  conApertura: boolean;
  huella?: string;
  fecha: string;
  hoy: string;
  previewFetching: boolean;
  mesInvalido: boolean;
}): boolean {
  if (args.isPending || args.evidencia.trim().length < 10) return false;
  if (!args.conApertura) return true;
  return !args.mesInvalido && Boolean(args.huella) && Boolean(args.fecha) && args.fecha < args.hoy && !args.previewFetching;
}

export function CertificacionCxcCard() {
  const hoy = useDiaNegocio();
  const [mes, setMes] = useState("");
  const [mesInvalido, setMesInvalido] = useState(false);
  const [evidencia, setEvidencia] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const fecha = finDeMes(mes);
  const { permitido, apertura, preview, guardar } = useCertificarCorteCxc(fecha < hoy ? fecha : "");
  const huella = preview.data?.fingerprint;
  if (!permitido) return null;

  const conApertura = Boolean(apertura.data);
  const puedeEnviar = puedeCertificarCorte({
    isPending: guardar.isPending, evidencia, conApertura, huella, fecha, hoy, previewFetching: preview.isFetching, mesInvalido,
  });

  const confirmarCertificacion = () => {
    if (!puedeEnviar) return;
    const onSuccess = () => { setEvidencia(""); setConfirmOpen(false); };
    if (!conApertura) guardar.mutate({ evidencia: evidencia.trim() }, { onSuccess });
    else if (huella) guardar.mutate({ fecha, fingerprint: huella, evidencia: evidencia.trim() }, { onSuccess });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Corte mensual de cuentas por cobrar</CardTitle>
        <CardDescription>Concilia los saldos por factura y moneda antes de certificar el cierre.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {apertura.isPending && <p role="status" className="text-body-sm text-muted-foreground">Consultando apertura…</p>}
        {apertura.isError && (
          <ErrorStateInline
            title="No se pudo consultar la apertura conciliada"
            message="Reintenta para verificar el inicio del historial de cortes."
            onRetry={() => void apertura.refetch()}
            retrying={apertura.isFetching}
          />
        )}
        {apertura.isSuccess && (
          <form noValidate className="space-y-3" onSubmit={(event) => {
            event.preventDefault();
            if (puedeEnviar) setConfirmOpen(true);
          }}>
            {apertura.data ? (
              <>
                <p className="text-body-sm">Apertura conciliada del <span className="tabular-nums">{formatDate(apertura.data)}</span>.</p>
                <div className="space-y-1.5">
                  <Label htmlFor="mes-certificacion-cxc">Mes a certificar</Label>
                  <MonthPickerMx
                    id="mes-certificacion-cxc"
                    value={mes}
                    max={hoy.slice(0, 7)}
                    onChange={(v) => { setMes(v); setEvidencia(""); }}
                    onInvalidChange={setMesInvalido}
                    className="w-full sm:w-48 md:w-44"
                  />
                </div>
                <VistaPreviaCxc fecha={fecha} hoy={hoy} preview={preview} />
              </>
            ) : <p className="text-body-sm text-muted-foreground">Registra la referencia del auxiliar que conciliaste con la cartera actual para iniciar el historial de cortes.</p>}
            <Label htmlFor="evidencia-certificacion-cxc">Referencia de conciliación</Label>
            <Input id="evidencia-certificacion-cxc" value={evidencia} onChange={(event) => setEvidencia(event.target.value)}
              minLength={10} maxLength={1000} required />
            <Button type="submit" disabled={!puedeEnviar} loading={guardar.isPending}>
              {apertura.data ? "Certificar corte de CxC" : "Registrar apertura conciliada"}
            </Button>
          </form>
        )}
        <ConfirmActionDialog
          open={confirmOpen}
          onOpenChange={(o) => { if (o || !guardar.isPending) setConfirmOpen(o); }}
          title={apertura.data ? "Confirmar certificación de corte CxC" : "Confirmar apertura conciliada"}
          description={
            apertura.data
              ? `Se certificará el corte mensual de cuentas por cobrar al ${formatDate(fecha)} con la referencia capturada.`
              : "Se registrará la apertura conciliada para iniciar el historial de cortes de CxC."
          }
          confirmLabel={apertura.data ? "Certificar corte" : "Registrar apertura"}
          isPending={guardar.isPending}
          onConfirm={confirmarCertificacion}
        />
      </CardContent>
    </Card>
  );
}
