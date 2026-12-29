import { newRequestId } from "@/lib/idempotency";
import { cambioMonedaFactura, claveIntentoPago, datosInicialesPagoProgramado, esPagoProgramadoRevertido, iniciarIntentoPago, leerIntentoPago, mismaCapturaPago, rechazoDefinitivoPago, terminarIntentoPago, type FormPago, type IntentoPagoProgramado } from "@/features/tesoreria/domain/intentoPagoProgramado";
import { notifyError } from "@/lib/ui/appFeedback";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { useDocumentTitle } from "@/hooks/shared/useDocumentTitle";
import { useFiltroUrl } from "@/hooks/shared/useFiltroUrl";
import { useCallback, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { useOptimisticSearchParams } from "nuqs/adapters/react-router/v8";
import { agruparPorSemana, puedeEjecutarPago, type FacturaProgramable } from "@/features/tesoreria/domain/pagosProgramados";
import { PageHeader } from "@/components/shared/PageHeader";
import { PageContainer } from "@/components/shared/PageContainer";
import { LoadingState } from "@/components/shared/states/LoadingState";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCuentasBancarias } from "@/features/tesoreria/hooks/useTesoreriaCuentas";
import { useEjecutarPagoProgramado } from "@/features/tesoreria/hooks/useEjecutarPagoProgramado";
import { usePagosProgramables } from "@/features/tesoreria/hooks/usePagosProgramables";
import { todayLocalISO } from "@/lib/date/today";
import { erroresPagoProgramado } from "@/features/tesoreria/domain/pagoProgramadoValidacion";
import { esPagoEfectivo } from "@/features/tesoreria/domain/conciliacionPago";
import { EjecutarPagoDialog } from "./_sections/EjecutarPagoDialog";
import { PagosProgramadosTablas } from "./_sections/PagosProgramadosTablas";
import { buildPagosProgramadosColumns, filtrarProgramables, FILTROS_BANDEJA, type FiltroBandeja } from "./_sections/pagosProgramadosColumns";
import { FILTRO_ANCHO } from "@/lib/ui/filterWidths";
import { usePermissions } from "@/hooks/shared/usePermissions";

export default function TesoreriaPagosProgramados() {
  useDocumentTitle("Pagos programados");
  const { canPagarProveedor } = usePermissions();
  const { data = [], isLoading, isError, refetch } = usePagosProgramables();

  const [filtro, setFiltro] = useFiltroUrl("mostrar", FILTROS_BANDEJA, "todas");
  const [facturaPago, setFacturaPago] = useState<FacturaProgramable | null>(null);
  const [form, setForm] = useState<FormPago>({
    cuentaBancariaId: "", fecha: todayLocalISO(), monto: 0, metodoPago: "Transferencia", referencia: "",
  });
  const [formInicial, setFormInicial] = useState<FormPago | null>(null);
  const isDirty = formInicial !== null && (Object.keys(formInicial) as (keyof FormPago)[])
    .some((campo) => form[campo] !== formInicial[campo]);

  const consultaCuentas = useCuentasBancarias();
  const cuentas = consultaCuentas.data;
  const ejecutarPago = useEjecutarPagoProgramado();
  const [pendiente, setPendiente] = useState<IntentoPagoProgramado | null>(null);
  const envioEnCursoRef = useRef(false);
  const ultimoConfirmado = useRef<string | null>(null);

  const cuentasCompatibles = useMemo(
    () => (cuentas ?? []).filter((c) => c.moneda === facturaPago?.moneda),
    [cuentas, facturaPago],
  );

  const abrirDialogoPago = (f: FacturaProgramable) => {
    let previo: IntentoPagoProgramado | null;
    try {
      const registro = leerIntentoPago(claveIntentoPago(f.id), f.moneda);
      previo = registro && "requestId" in registro ? registro : null;
      ultimoConfirmado.current = registro && "confirmado" in registro ? registro.confirmado : null;
    } catch (error) {
      notifyError(undefined, { title: "Verifica el último pago de esta factura antes de registrar otro", error });
      return;
    }
    setFacturaPago(f);
    setPendiente(previo);
    const datosIniciales = datosInicialesPagoProgramado(f, todayLocalISO());
    setFormInicial(datosIniciales);
    setForm(previo?.form ?? datosIniciales);
  };

  const setField = <K extends keyof FormPago>(key: K, value: FormPago[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const manejarFalloPago = async (error: unknown, intento: IntentoPagoProgramado | undefined,
    clave: string, nuevaLlave: string, scope: ReturnType<typeof captureAuthOperationScope>) => {
    if (!intento) notifyError(undefined, { title: "No se pudo preparar el pago", error });
    if (intento && esPagoProgramadoRevertido(error)) {
      await terminarIntentoPago(clave, intento.requestId, false);
      if (scope.isCurrent()) { setPendiente(null); setFacturaPago(null); }
      return;
    }
    if (intento && rechazoDefinitivoPago(error, intento.requestId !== nuevaLlave)) {
      await terminarIntentoPago(clave, intento.requestId, false);
      if (scope.isCurrent()) { ultimoConfirmado.current = intento.confirmadoAnterior; setPendiente(null); }
    }
    if (cambioMonedaFactura(error) && scope.isCurrent()) { setFacturaPago(null); void refetch(); }
  };

  const handleEjecutar = async () => {
    if (!canPagarProveedor || envioEnCursoRef.current || !facturaPago) return;
    const scope = captureAuthOperationScope();
    const clave = claveIntentoPago(facturaPago.id);
    if (!clave || (!pendiente && Object.keys(erroresPagoProgramado(form, facturaPago)).length > 0)) return;
    envioEnCursoRef.current = true;
    const nuevaLlave = newRequestId();
    let intento: IntentoPagoProgramado | undefined;
    try {
      intento = await iniciarIntentoPago(clave, form, ultimoConfirmado.current, facturaPago.moneda, nuevaLlave);
      scope.assertCurrent();
      const original = intento.form;
      setPendiente(intento);
      if (!mismaCapturaPago(original, form)) { setForm(original); return; }
      await ejecutarPago.mutateAsync({
        ...original, facturaId: facturaPago.id,
        cuentaBancariaId: esPagoEfectivo(original.metodoPago) ? null : original.cuentaBancariaId,
        requestId: intento.requestId, moneda: intento.moneda, proveedorNombre: facturaPago.proveedor_nombre,
      });
      await terminarIntentoPago(clave, intento.requestId, true);
      if (scope.isCurrent()) { setPendiente(null); setFacturaPago(null); }
    } catch (error) {
      await manejarFalloPago(error, intento, clave, nuevaLlave, scope);
    } finally { envioEnCursoRef.current = false; }
  };

  const programables = useMemo(() => filtrarProgramables(data, filtro), [data, filtro]);

  const semanas = useMemo(() => agruparPorSemana(programables), [programables]);
  const sinFecha = useMemo(
    () => programables.filter((r) => !r.fecha_programada_pago && !r.fecha_vencimiento),
    [programables],
  );

  const navigate = useNavigate();
  const { pathname } = useLocation();
  const search = useOptimisticSearchParams().toString();
  const abrirFactura = useCallback(
    (f: FacturaProgramable) => navigate(
      `/compras/facturas/${f.id}?tab=fiscal${puedeEjecutarPago(f) && !f.fecha_programada_pago ? "#programacion-pago" : ""}`,
      { state: { from: search ? `${pathname}?${search}` : pathname } },
    ),
    [navigate, pathname, search],
  );
  const columns = useMemo(
    () => buildPagosProgramadosColumns(abrirDialogoPago, abrirFactura, canPagarProveedor),
    [abrirFactura, canPagarProveedor],
  );

  // R-05: la bandeja debe ofrecer reintento si la consulta falla o se cuelga.
  if (isLoading || isError) {
    return (
      <PageContainer finance width="wide">
        <PageHeader title="Pagos programados" description="Bandeja semanal de Tesorería." />
        <LoadingState
          label="Cargando pagos programados…"
          error={isError}
          onRetry={() => { void refetch(); }}
          errorLabel="No se pudieron cargar los pagos programados."
        />
      </PageContainer>
    );
  }

  return (
    <PageContainer finance width="wide">
      <PageHeader
        title="Pagos programados"
        description="Bandeja semanal de Tesorería. Agrupación por fecha programada (o vencimiento)."
      />

      {/* B-030: filtro explícito y visible. Default: "Todas" para no ocultar
          facturas silenciosamente como hacía la RPC anterior. */}
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor="mostrar-pagos-programados" className="font-normal text-muted-foreground">Mostrar:</Label>
        <Select value={filtro} onValueChange={(v) => setFiltro(v as FiltroBandeja)}>
          <SelectTrigger id="mostrar-pagos-programados" className={`${FILTRO_ANCHO.lg} sm:min-w-[20rem]`}
            aria-describedby={filtro === "treinta_dias" ? "criterio-pagos-30-dias" : undefined}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Todas las pendientes</SelectItem>
            <SelectItem value="programadas">Solo con pago programado</SelectItem>
            <SelectItem value="treinta_dias">Pago programado o vencimiento en 30 días</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {filtro === "treinta_dias" && (
        <p id="criterio-pagos-30-dias" className="text-body-sm text-muted-foreground">
          Se usa la fecha de pago programado. Si no existe, se usa el vencimiento.
        </p>
      )}

      <PagosProgramadosTablas semanas={semanas} sinFecha={sinFecha} columns={columns}
        onVerTodas={filtro !== "todas" ? () => setFiltro("todas") : undefined}
        onEjecutarPago={canPagarProveedor ? abrirDialogoPago : undefined} onAbrirFactura={abrirFactura} />

      <EjecutarPagoDialog
        facturaPago={canPagarProveedor ? facturaPago : null}
        onClose={() => { if (!envioEnCursoRef.current) setFacturaPago(null); }}
        cuentasCompatibles={cuentasCompatibles}
        consultaCuentas={consultaCuentas}
        form={form}
        setField={setField}
        onEjecutar={handleEjecutar}
        recuperando={Boolean(pendiente)}
        isDirty={!pendiente && isDirty}
        isPending={ejecutarPago.isPending}
      />
    </PageContainer>
  );
}
