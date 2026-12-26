import { useState } from "react";
import { Pencil } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { Button } from "@/components/ui/button";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
import { corregirPagoProveedor, type PropuestaPago } from "../services/corregirPagoProveedor";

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

function Resumen({ propuesta: p, distinta }: { propuesta: PropuestaPago; distinta: boolean }) {
  const moneda = (n: number) => formatCurrency(n, p.moneda);
  return <div className="space-y-1 rounded-md border p-3">
    <p>PDF verificado · {p.concepto} · {p.referencia}</p>
    {distinta ? <>
      <p>Saldo en la cuenta original · {moneda(p.saldoOrigen)} → {moneda(p.saldoOrigen + p.importe)}</p>
      <p>Saldo en la cuenta correcta · {moneda(p.saldoDestino)} → {moneda(p.saldoDestino - p.importe)}</p>
    </> : <p>El saldo actual se mantiene en {moneda(p.saldoOrigen)}. Cambian los cortes entre las dos fechas.</p>}
    <p>Comprueba el beneficiario, la factura y el rastreo. La conciliación se confirma por separado.</p>
  </div>;
}

function Editor({ pago, factura, cerrar }: Props) {
  const [banco, elegir] = useState(pago.cuenta_bancaria_id ?? "");
  const [fecha, fechar] = useState(pago.fecha_pago);
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const [propuesta, proponer] = useState<PropuestaPago>();
  const [motivo, anotar] = useState("");
  const [ocupado, esperar] = useState(false);
  const [error, advertir] = useState("");
  const qc = useQueryClient();
  const bancos = useBancos(pago, banco, fecha);
  const habilitado = bancos.habilitado && !fechaInvalida && !ocupado && (!propuesta || motivo.trim().length >= 10);

  async function revisar() {
    if (!habilitado) return;
    const scope = captureAuthOperationScope();
    esperar(true);
    advertir("");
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
      notifySuccess(undefined, { title: r.estado === "registrado"
        ? "Pago corregido. Falta confirmar el cruce bancario." : "El pago ya tiene esa fecha y cuenta." });
      cerrar();
    } catch (e) {
      if (!scope.isCurrent()) return;
      proponer(undefined);
      advertir(e instanceof Error ? e.message : "Actualiza el pago antes de reintentar.");
    } finally {
      if (scope.isCurrent()) esperar(false);
    }
  }

  const bloqueado = ocupado || !!propuesta;
  const footer = <>
    <Button variant="outline" disabled={ocupado} onClick={() => propuesta ? proponer(undefined) : cerrar()}>
      {propuesta ? "Volver" : "Cancelar"}
    </Button>
    <Button disabled={!habilitado} loading={ocupado} onClick={revisar}>
      {propuesta ? "Confirmar corrección" : "Revisar cambio"}
    </Button>
  </>;
  return <FormDialogShell open onOpenChange={o => !o && cerrar()} title="Corregir pago de proveedor" icon={Pencil}
    description="Revisa la cuenta o la fecha con el PDF verificado. Conserva el pago y el cargo originales."
    isDirty={bancos.cambio} busy={ocupado} footer={footer}>
    <div className="space-y-3 text-body-sm">
      <p>{factura.proveedor_nombre} · {factura.folio_proveedor || factura.folio_interno} · {formatCurrency(pago.monto, pago.moneda)}</p>
      <p>Registrado el {formatDate(pago.fecha_pago)} · {bancos.origen && etiquetaCuenta(bancos.origen)}</p>
      <p>En Conciliación, clasifica antes el cargo del PDF como costo, gasto o activo. Indica su CFDI, invoice extranjera,
        contrato, orden bancaria o pedimento y resuelve las aclaraciones.</p>
      <Label htmlFor="cuenta-pago-revisada">Cuenta del cargo</Label>
      <Select value={banco} onValueChange={elegir} disabled={bloqueado}>
        <SelectTrigger id="cuenta-pago-revisada"><SelectValue /></SelectTrigger>
        <SelectContent>{bancos.cuentas.map(c => <SelectItem key={c.id} value={c.id}>{etiquetaCuenta(c)}</SelectItem>)}</SelectContent>
      </Select>
      <Label htmlFor="fecha-pago-revisada">Fecha del cargo</Label>
      <DatePickerMx value={fecha} onChange={fechar} onInvalidChange={setFechaInvalida} disabled={bloqueado} id="fecha-pago-revisada" />
      {bancos.fallo && <p role="alert" className="text-body-sm text-destructive">No se pudieron verificar las cuentas. Vuelve a abrir el detalle.</p>}
      {bancos.previo && <p role="alert" className="text-body-sm text-warning">La fecha es anterior al inicio de la cuenta. Conserva el pago y coteja el estado,
        el REP y el saldo de apertura con el despacho en LibrePaq. Evita duplicar el cargo en LibreCarga.</p>}
      {error && <p role="alert" className="text-body-sm text-destructive">{error}</p>}
      {propuesta && <>
        <Resumen propuesta={propuesta} distinta={banco !== pago.cuenta_bancaria_id} />
        <Label htmlFor="motivo-pago-revisado">Motivo y referencia del comprobante (mínimo 10 caracteres)</Label>
        <Textarea id="motivo-pago-revisado" value={motivo} maxLength={500} disabled={ocupado} onChange={e => anotar(e.target.value)} />
      </>}
    </div>
  </FormDialogShell>;
}
