import { Ban, AlertCircle, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { MOTIVOS_CANCELACION_SAT } from "@/constants/catalogosSAT";
import { formatCurrency } from "@/lib/formatters";
import type { MotivoCancelacionSat } from "@/features/facturacion/services/facturapi";
import { useCancelarFacturaController } from "@/features/facturacion/hooks/useCancelarFacturaController";
import { SelectorSustituta } from "@/features/facturacion/components/cancelacion/SelectorSustituta";
import { BannersCondicionesSAT } from "@/features/facturacion/components/cancelacion/BannersCondicionesSAT";
import { DialogConsultarFacturapi } from "@/features/facturacion/components/detalle/DialogConsultarFacturapi";

interface Props {
  facturaId: string | null;
  numero?: string;
  fechaEmision?: string | null;
  total?: number | null;
  moneda?: string | null;
  tipoCambio?: number | null;
  clienteNombre?: string | null;
  rfcCliente?: string | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onAbrirSustituir?: () => void;
}

function formatTotalComprobante(total?: number | null, moneda?: string | null) {
  return total != null && Number.isFinite(total) ? formatCurrency(total, moneda ?? "MXN") : "No disponible";
}

function etiquetaSustituta(s: { numero?: string | null; serie?: string | null; folio_fiscal?: number | string | null; uuid_fiscal?: string | null }) {
  return s.numero || [s.serie, s.folio_fiscal].join("") || s.uuid_fiscal;
}

function DialogCancelarFooter({
  errorMessage, isPending, puedeConfirmar, onConsultar, onCerrar, onConfirm,
}: {
  errorMessage: string | null;
  isPending: boolean;
  puedeConfirmar: boolean;
  onConsultar: () => void;
  onCerrar: () => void;
  onConfirm: () => void;
}) {
  return (
    <>
      {errorMessage && (
        <Button type="button" variant="outline" onClick={onConsultar} disabled={isPending} className="mr-auto">
          <Search className="h-4 w-4 mr-1" /> Consultar en FacturAPI
        </Button>
      )}
      <FormDialogCancelarBoton onCancelar={onCerrar} disabled={isPending}>Cerrar</FormDialogCancelarBoton>
      <Button variant="destructive" onClick={onConfirm} disabled={isPending || !puedeConfirmar} loading={isPending}>
        {isPending ? "Cancelando…" : "Confirmar cancelación"}
      </Button>
    </>
  );
}

export function DialogCancelarFactura({
  facturaId, numero, fechaEmision, total, moneda, tipoCambio, clienteNombre, rfcCliente, open, onOpenChange, onAbrirSustituir,
}: Props) {
  const {
    cancelar,
    motivo,
    setMotivo,
    sustitutaId,
    setSustitutaId,
    consultarOpen,
    setConsultarOpen,
    cond,
    sustitutasQ,
    sustitutasTimbradas,
    sustitutaElegida,
    requiereSustituta,
    puedeConfirmar,
    onConfirm,
    abrirWizard,
    errorMessage,
  } = useCancelarFacturaController({ facturaId, fechaEmision, total, moneda, tipoCambio, rfcCliente, open, onOpenChange, onAbrirSustituir });

  if (!facturaId) return null;

  return (
    <>
      <FormDialogShell
        open={open}
        onOpenChange={onOpenChange}
        icon={Ban}
        title={`Cancelar CFDI ${numero ?? ""}`}
        description="Esta acción se enviará al SAT a través de Facturapi y es irreversible una vez aceptada o procesada."
        size="lg"
        isDirty={motivo !== "02" || Boolean(sustitutaId)}
        busy={cancelar.isPending}
        footer={
          <DialogCancelarFooter
            errorMessage={errorMessage}
            isPending={cancelar.isPending}
            puedeConfirmar={puedeConfirmar}
            onConsultar={() => setConsultarOpen(true)}
            onCerrar={() => onOpenChange(false)}
            onConfirm={onConfirm}
          />
        }
      >
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-md border bg-muted/30 p-3 text-body-sm">
          <div>
            <dt className="text-muted-foreground">Cliente / Receptor</dt>
            <dd className="font-medium">{clienteNombre ?? "Cliente no disponible"} · {rfcCliente ?? "Sin RFC"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Total del comprobante</dt>
            <dd className="font-medium tabular-nums">{formatTotalComprobante(total, moneda)}</dd>
          </div>
        </dl>

        <BannersCondicionesSAT {...cond} />

        {errorMessage && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription className="whitespace-pre-line">{errorMessage}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-2">
          <Label htmlFor="cancelacion-motivo-sat">Motivo SAT</Label>
          <Select value={motivo} onValueChange={(v) => setMotivo(v as MotivoCancelacionSat)} disabled={cancelar.isPending}>
            <SelectTrigger id="cancelacion-motivo-sat"><SelectValue /></SelectTrigger>
            <SelectContent>
              {MOTIVOS_CANCELACION_SAT.map((m) => (
                <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {requiereSustituta && (
          <div className="space-y-2">
            <Label htmlFor="cancelacion-sustituta">Factura sustituta timbrada</Label>
            <SelectorSustituta
              id="cancelacion-sustituta"
              isLoading={sustitutasQ.isLoading}
              isError={sustitutasQ.isError}
              retrying={sustitutasQ.isFetching}
              onRetry={() => void sustitutasQ.refetch()}
              sustitutasTimbradas={sustitutasTimbradas}
              value={sustitutaId}
              onChange={setSustitutaId}
              disabled={cancelar.isPending}
              onAbrirSustituir={onAbrirSustituir ? abrirWizard : undefined}
            />
            {puedeConfirmar && sustitutaElegida && (
              <p className="text-body-sm" role="status">
                CFDI que sustituirá a esta factura al confirmar: <strong>{etiquetaSustituta(sustitutaElegida)}</strong>
              </p>
            )}
          </div>
        )}
      </FormDialogShell>

      <DialogConsultarFacturapi
        facturaId={facturaId}
        numero={numero ?? ""}
        open={consultarOpen}
        onOpenChange={setConsultarOpen}
      />
    </>
  );
}
