import { useState } from "react";
import { CheckCircle2, Pencil } from "lucide-react";
import { Link } from "react-router";
import { ROUTES } from "@/constants/routes";
import { useQueryClient } from "@tanstack/react-query";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { Button } from "@/components/ui/button";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { hoyMx } from "@/lib/date/mx";
import { useOrgFilter } from "@/hooks/shared/useOrgFilter";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { useAuth } from "@/lib/contexts/AuthContext";
import { revisaBanco } from "@/lib/conciliacion2027";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { esAnteriorAlCorte } from "@/lib/domain/corteSaldo";
import { notifySuccess } from "@/lib/ui/appFeedback";
import { etiquetaCuenta } from "@/features/anticipos-proveedor/domain/etiquetaCuenta";
import { useCuentasBancarias } from "@/features/tesoreria";
import { invalidatePagoProveedorQueries } from "../hooks/usePagosProveedor";
import type { PagoEditable } from "../hooks/usePagoProveedorForm";
import type { FacturaCxP } from "../services";
import { CorreccionPagoProveedorError, corregirPagoProveedor, type PropuestaPago } from "../services/corregirPagoProveedor";

interface Props {
  factura: Pick<FacturaCxP, "id" | "proveedor_nombre" | "folio_proveedor" | "folio_interno">;
  pago: PagoEditable;
  cerrar: () => void;
}

export function CorregirPagoProveedor(props: Props) {
  const { user } = useAuth();
  const { role } = usePermissions();
  const { organizationId } = useOrgFilter();
  if (!user || !organizationId || !revisaBanco(role)) return null;
  return <Editor key={JSON.stringify([user.id, organizationId, role, props.pago.id])} {...props} />;
}

function useBancos(pago: PagoEditable, banco: string, fecha: string) {
  const consulta = useCuentasBancarias(true);
  const cuentas = consulta.data?.filter(c => c.moneda === pago.moneda) ?? [];
  const origen = cuentas.find(c => c.id === pago.cuenta_bancaria_id);
  const destino = cuentas.find(c => c.id === banco);
  const previo = esAnteriorAlCorte(pago.fecha_pago, origen?.fecha_saldo_inicial)
    || esAnteriorAlCorte(fecha, destino?.fecha_saldo_inicial);
  const cambio = banco !== pago.cuenta_bancaria_id || fecha !== pago.fecha_pago;
  const habilitado = cambio && !!fecha && !!origen && !!destino && !previo && !consulta.isError;
  return { cuentas, origen, destino, previo, habilitado, cambio, fallo: consulta.isError };
}

function Resumen({ propuesta: p, origen, destino, fecha, cambiaCuenta }: {
  propuesta: PropuestaPago;
  origen: string;
  destino: string;
  fecha: string;
  cambiaCuenta: boolean;
}) {
  const moneda = (n: number) => formatCurrency(n, p.moneda);
  return <div className="space-y-1 rounded-md border p-3">
    <p><strong>Cargo del PDF verificado</strong> · {formatDate(fecha)} · {p.concepto} · <span className="font-mono">{p.referencia}</span></p>
    {cambiaCuenta ? <>
      <p className="font-medium">Saldos actuales antes y después</p>
      <p className="tabular-nums">{origen} · {moneda(p.saldoOrigen)} → {moneda(p.saldoOrigen + p.importe)}</p>
      <p className="tabular-nums">{destino} · {moneda(p.saldoDestino)} → {moneda(p.saldoDestino - p.importe)}</p>
    </> : <p className="tabular-nums">El saldo actual se mantiene en {moneda(p.saldoOrigen)}. Cambian los cortes entre las dos fechas.</p>}
    <p>Comprueba el beneficiario, la factura y el rastreo. Después de corregir el pago podrás vincular el cargo del PDF.</p>
  </div>;
}

function Editor({ pago, factura, cerrar }: Props) {
  const [banco, elegir] = useState(pago.cuenta_bancaria_id ?? "");
  const [fecha, fechar] = useState(pago.fecha_pago);
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const [propuesta, proponer] = useState<PropuestaPago>();
  const [motivo, anotar] = useState("");
  const [ocupado, esperar] = useState(false);
  const [error, advertir] = useState<Error>();
  const [corregido, marcarCorregido] = useState(false);
  const qc = useQueryClient();
  const bancos = useBancos(pago, banco, fecha);
  const habilitado = bancos.habilitado && !fechaInvalida && !ocupado && (!propuesta || motivo.trim().length >= 10);

  async function revisar() {
    if (!habilitado) return;
    const scope = captureAuthOperationScope();
    esperar(true);
    advertir(undefined);
    try {
      const r = await corregirPagoProveedor(pago, factura.id, banco, fecha,
        propuesta && { version: propuesta.version, motivo });
      if (!scope.isCurrent()) return;
      if (r.estado === "propuesta") {
        proponer(r);
        anotar("");
        return;
      }
      invalidatePagoProveedorQueries(qc, factura.id, true);
      if (r.estado === "registrado") {
        marcarCorregido(true);
      } else {
        notifySuccess(undefined, { title: "El pago ya tiene esa fecha y cuenta." });
        cerrar();
      }
    } catch (e) {
      if (!scope.isCurrent()) return;
      proponer(undefined);
      advertir(e instanceof Error ? e : new Error("Actualiza el pago antes de reintentar."));
    } finally {
      if (scope.isCurrent()) esperar(false);
    }
  }

  const cuentaOrigen = bancos.origen ? etiquetaCuenta(bancos.origen) : "Cuenta original";
  const cuentaDestino = bancos.destino ? etiquetaCuenta(bancos.destino) : "Cuenta del cargo";
  const estadoUrl = `${ROUTES.TESORERIA_CONCILIACION}?${new URLSearchParams({ cuenta: banco, mes: fecha.slice(0, 7) })}`;
  if (corregido) {
    return <PagoCorregido {...{ cerrar, pago, fecha, cuentaDestino, estadoUrl }} referencia={propuesta?.referencia} />;
  }

  const bloqueado = ocupado || !!propuesta;
  const footer = <FooterCorreccion propuesta={!!propuesta} ocupado={ocupado} habilitado={habilitado}
    onVolver={() => proponer(undefined)} onCerrar={cerrar} onRevisar={revisar} />;
  return <FormDialogShell open onOpenChange={o => !o && cerrar()} title="Corregir pago de proveedor" icon={Pencil}
    description="Revisa la cuenta o la fecha con el PDF verificado. Conserva el pago y el cargo originales."
    isDirty={bancos.cambio || motivo.trim().length > 0} busy={ocupado} footer={footer}>
    <div className="space-y-3 text-body-sm">
      <p className="tabular-nums">{factura.proveedor_nombre} · <span className="font-mono">{factura.folio_proveedor || factura.folio_interno}</span> · {formatCurrency(pago.monto, pago.moneda)}</p>
      <p>Pago registrado · {formatDate(pago.fecha_pago)} · {cuentaOrigen}</p>
      {!propuesta && <p>Para revisar el cambio, el cargo del PDF debe estar clasificado como costo, gasto o activo,
        con soporte identificado y sus aclaraciones resueltas.</p>}
      <Label htmlFor="cuenta-pago-revisada">Cuenta del cargo en el PDF</Label>
      <Select value={banco} onValueChange={elegir} disabled={bloqueado}>
        <SelectTrigger id="cuenta-pago-revisada"><SelectValue /></SelectTrigger>
        <SelectContent>{bancos.cuentas.map(c => <SelectItem key={c.id} value={c.id}>{etiquetaCuenta(c)}</SelectItem>)}</SelectContent>
      </Select>
      <Label htmlFor="fecha-pago-revisada">Fecha del cargo</Label>
      <DatePickerMx value={fecha} onChange={fechar} onInvalidChange={setFechaInvalida}
        max={hoyMx()} disabled={bloqueado} id="fecha-pago-revisada" />
      <AvisosCorreccion fallo={bancos.fallo} previo={bancos.previo} {...{ error, estadoUrl }} />
      {propuesta && <>
        <Resumen propuesta={propuesta} origen={cuentaOrigen} destino={cuentaDestino} fecha={fecha}
          cambiaCuenta={banco !== pago.cuenta_bancaria_id} />
        <Label htmlFor="motivo-pago-revisado">Motivo y referencia del comprobante (mínimo 10 caracteres)</Label>
        <Textarea id="motivo-pago-revisado" value={motivo} maxLength={500} disabled={ocupado} onChange={e => anotar(e.target.value)} />
      </>}
    </div>
  </FormDialogShell>;
}

function FooterCorreccion({ propuesta, ocupado, habilitado, onVolver, onCerrar, onRevisar }: {
  propuesta: boolean; ocupado: boolean; habilitado: boolean;
  onVolver: () => void; onCerrar: () => void; onRevisar: () => void;
}) {
  return <>
    {propuesta
      ? <Button variant="outline" disabled={ocupado} onClick={onVolver}>Volver</Button>
      : <FormDialogCancelarBoton onCancelar={onCerrar} disabled={ocupado} />}
    <Button disabled={!habilitado} loading={ocupado} onClick={onRevisar}>
      {propuesta ? "Confirmar corrección" : "Revisar cambio"}
    </Button>
  </>;
}

function AvisosCorreccion({ fallo, previo, error, estadoUrl }: {
  fallo: boolean; previo: boolean; error?: Error; estadoUrl: string;
}) {
  const revisarPdf = error instanceof CorreccionPagoProveedorError &&
    ["LC_PAGO_SOPORTE", "LC_PAGO_CLASIFICACION", "LC_PAGO_VINCULO"].includes(error.codigo);
  return <>
    {fallo && <p role="alert" className="text-body-sm text-destructive">No se pudieron verificar las cuentas. Vuelve a abrir el detalle.</p>}
    {previo && <p role="alert" className="text-body-sm text-warning">La fecha es anterior al inicio de la cuenta. Conserva el pago y coteja el estado,
      el REP y el saldo de apertura con el despacho en LibrePaq. Evita duplicar el cargo en LibreCarga.</p>}
    {error && <div role="alert" className="space-y-2">
      <p className="text-body-sm text-destructive">{error.message}</p>
      {revisarPdf && <Link to={estadoUrl} className="text-primary underline">Abrir estado bancario</Link>}
    </div>}
  </>;
}

function PagoCorregido({ cerrar, pago, fecha, cuentaDestino, estadoUrl, referencia }: Pick<Props, "cerrar" | "pago"> & {
  fecha: string; cuentaDestino: string; estadoUrl: string; referencia?: string;
}) {
  return <FormDialogShell open onOpenChange={o => !o && cerrar()} title="Pago corregido" icon={CheckCircle2}
    description="Falta vincular el cargo en el estado bancario." footer={<>
      <Button variant="outline" onClick={cerrar}>Cerrar</Button>
      <Button asChild><Link to={estadoUrl}>Abrir estado bancario</Link></Button>
    </>}>
    <p role="status" className="text-body tabular-nums">
      {cuentaDestino} · {formatDate(fecha)} · {formatCurrency(pago.monto, pago.moneda)}
      {referencia && <> · Referencia <span className="font-mono">{referencia}</span></>}
    </p>
  </FormDialogShell>;
}
