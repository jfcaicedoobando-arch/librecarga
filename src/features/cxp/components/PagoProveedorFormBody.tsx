/**
 * Cuerpo del formulario para DialogRegistrarPagoProveedor.
 * Extraído para mantener el dialog <= 200 líneas.
 */
import { AlertTriangle, Info } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { etiquetaCuenta } from "@/features/anticipos-proveedor/domain/etiquetaCuenta";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormSection } from "./facturaFormPrimitives";
import { CampoMontoPago, PagoSaldoRestante } from "./PagoProveedorBits";
import { referenciaHint } from "./pagoProveedorHelpers";
import { formatCurrency, formatNumber, formatDate } from "@/lib/formatters";
import { hoyMx } from "@/lib/date/mx";
import { PagoImpactoPreview } from "./PagoImpactoPreview";
import { TcPagoField } from "./TcPagoField";
import { PagoProveedorCuentaField } from "./PagoProveedorCuentaField";
import { PagoProveedorDiferenciaField } from "./PagoProveedorDiferenciaField";
import type { Moneda, PagoProveedorFormBodyProps as Props } from "./PagoProveedorFormBody.types";

function AvisosValidacion({ avisos }: { avisos: string[] }) {
  if (avisos.length === 0) return null;
  return (
    <Alert variant="warning" role="status" className="py-2.5">
      <AlertTriangle className="size-4" aria-hidden />
      <AlertTitle className="text-body-sm font-semibold">Revisa la factura</AlertTitle>
      <AlertDescription><ul className="list-disc pl-4 space-y-0.5 text-body-sm">{avisos.map((a) => <li key={a}>{a}</li>)}</ul></AlertDescription>
    </Alert>
  );
}
function AlertaSobregiro({ p }: { p: Props }) {
  if (!p.sobregiro || !p.cuentaSeleccionada || p.saldoCuentaSeleccionada == null) return null;
  return (
    <Alert variant="destructive" className="py-2.5">
      <AlertTriangle className="size-4" aria-hidden />
      <AlertDescription className="text-body-sm">
        Saldo insuficiente en la cuenta bancaria ({etiquetaCuenta(p.cuentaSeleccionada)}). Saldo disponible:{" "}
        <strong className="tabular-nums">{formatCurrency(p.saldoCuentaSeleccionada, p.cuentaSeleccionada.moneda)}</strong>.
        {p.fecha && p.fecha < hoyMx() && (
          <p className="mt-1">Se valida el saldo actual del auxiliar. Si el pago ya se realizó, revisa el cargo
            del {formatDate(p.fecha)} en Tesorería › Conciliación bancaria antes de registrarlo.</p>
        )}
      </AlertDescription>
    </Alert>
  );
}
function ResumenPago({ p }: { p: Props }) {
  if (!p.requiereCuenta || !p.cuentaSeleccionada || !p.factura || !p.fecha) return null;
  return (
    <Alert variant="info" role="status" className="py-2.5">
      <Info className="size-4" aria-hidden />
      <AlertTitle className="text-body-sm font-semibold">Revisa el pago antes de guardar</AlertTitle>
      <AlertDescription className="text-body-sm">
        <p>{p.factura.proveedor_nombre} · {formatDate(p.fecha)}</p>
        <p>{etiquetaCuenta(p.cuentaSeleccionada)}</p>
      </AlertDescription>
    </Alert>
  );
}

export function PagoProveedorFormBody(p: Props) {
  const errorVisible = p.monto === "" ? null : p.validacion.error;
  const campoError = p.validacion.campoError;
  const errorMonto = campoError === "monto" ? errorVisible : null;
  return (
    <div className="space-y-6">
      <AvisosValidacion avisos={p.validacion.avisos} />

      <FormSection title="Fecha y método">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label htmlFor="pago-prov-fecha">Fecha de pago</Label>
            <DatePickerMx
              id="pago-prov-fecha"
              value={p.fecha}
              onChange={p.setFecha}
              max={hoyMx()}
              onInvalidChange={p.onFechaInvalidChange}
              className="w-full"
              errorText={campoError === "fecha" ? errorVisible : null}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="pago-prov-metodo">Método</Label>
            <Select value={p.metodo} onValueChange={p.setMetodo}>
              <SelectTrigger id="pago-prov-metodo"><SelectValue /></SelectTrigger>
              <SelectContent>
                {p.metodosDisponibles.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <PagoProveedorCuentaField
          cuentas={p.cuentas}
          cuentasCargando={p.cuentasCargando}
          cuentasError={p.cuentasError}
          reintentarCuentas={p.reintentarCuentas}
          cuentaId={p.cuentaId}
          setCuentaId={p.setCuentaId}
          requiereCuenta={p.requiereCuenta}
          fecha={p.fecha}
        />
        <AlertaSobregiro p={p} />
      </FormSection>

      <FormSection title="Monto">
        <div className={cn("grid grid-cols-1 gap-3", p.showTc ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
          <CampoMontoPago monto={p.monto} moneda={p.moneda} onChange={p.setMonto} error={errorMonto} autoFocus />

          <div className="space-y-1">
            <Label htmlFor="pago-prov-moneda">Moneda de pago</Label>
            <Select value={p.moneda} onValueChange={(v) => p.setMoneda(v as Moneda)}>
              <SelectTrigger id="pago-prov-moneda"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="MXN">MXN</SelectItem>
                <SelectItem value="USD">USD</SelectItem>
                <SelectItem value="EUR">EUR</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {p.showTc && (
            <TcPagoField
              tc={p.tc}
              setTc={p.setTc}
              tcDof={p.tcDof}
              cargandoTcDof={p.cargandoTcDof}
              aplicarTcDof={p.aplicarTcDof}
              moneda={p.moneda === "MXN" ? p.factura?.moneda : p.moneda}
            />
          )}
        </div>

        {!campoError && errorVisible && (
          <p role="alert" className="text-body-sm text-destructive">{errorVisible}</p>
        )}

        <PagoSaldoRestante factura={p.factura} saldoRestante={p.saldoRestante} excede={p.excede} />

        <PagoImpactoPreview
          impacto={p.impacto}
          proveedorNombre={p.factura?.proveedor_nombre ?? "el proveedor"}
          cargandoProveedor={p.cargandoSaldoProveedor}
        />

        {p.esUsdPagadoEnMxn && p.factura && (
          <p role="status" className="text-body-sm text-muted-foreground tabular-nums">
            {p.bloqueadoPorTc
              ? "Captura el tipo de cambio para validar el pago contra el saldo en " + p.factura.moneda + "."
              : (
                <>
                  Equivalente:{" "}
                  <span className="font-medium text-foreground">
                    {p.factura.moneda} {formatNumber(p.montoEnMonedaFactura, { decimals: 2 })}
                  </span>{" "}
                  al TC capturado.
                </>
              )}
          </p>
        )}
      </FormSection>

      <PagoProveedorDiferenciaField
        soportaDiferenciaCambiaria={p.soportaDiferenciaCambiaria}
        esUsdPagadoEnMxn={p.esUsdPagadoEnMxn}
        diffMxn={p.diffMxn}
        setDiffMxn={p.setDiffMxn}
        factura={p.factura}
      />

      <ResumenPago p={p} />

      <FormSection title="Referencia y notas">
        <div className="space-y-1">
          <Label htmlFor="pago-prov-referencia">Referencia</Label>
          <Input
            id="pago-prov-referencia"
            value={p.referencia}
            onChange={(e) => p.setReferencia(e.target.value)}
            placeholder={referenciaHint(p.metodo)}
          />
          <p className="text-label text-muted-foreground">{referenciaHint(p.metodo)}</p>
        </div>
        <div className="space-y-1">
          <Label htmlFor="pago-prov-notas">Notas</Label>
          <Textarea
            id="pago-prov-notas"
            value={p.notas}
            onChange={(e) => p.setNotas(e.target.value)}
            rows={2}
            placeholder="Observaciones internas…"
          />
        </div>
      </FormSection>
    </div>
  );
}
