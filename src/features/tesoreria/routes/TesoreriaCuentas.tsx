import { useDocumentTitle } from "@/hooks/shared/useDocumentTitle";
import { cuentasActivasParaTraspaso } from "@/features/tesoreria/domain/cuentasTraspaso";
import { useState } from "react";
import { Landmark, Plus } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { KpiGridSkeleton } from "@/components/shared/skeletons";
import { AsyncBoundary } from "@/components/shared/states/AsyncBoundary";
import { PageHeader } from "@/components/shared/PageHeader";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogFooterActions } from "@/components/shared/FormDialogFooter";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { PageContainer } from "@/components/shared/PageContainer";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { useTesoreriaCuentasController } from "@/features/tesoreria/hooks/useTesoreriaCuentasController";
import { useSaldosCuentas } from "@/features/tesoreria/hooks/useTesoreriaCuentas";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { CuentaBancariaCard } from "./_sections/CuentaBancariaCard";
import { NuevaCuentaFormFields } from "./_sections/NuevaCuentaFormFields";
import { TraspasoCuentasAction, AvisoTraspasoRequisitos } from "./_sections/TraspasoCuentasAction";
import { DialogTraspasoCuentas } from "./_sections/DialogTraspasoCuentas";


export default function TesoreriaCuentas() {
  useDocumentTitle("Cuentas bancarias");
  const {
    cuentas, isLoading, isError, refetch, open, setOpen, form, isDirty, setField, submit, submitting,
    editTarget, solicitarEditar, monedaBloqueada, avisoRecalculo,
    deleteTarget, solicitarEliminar, cancelarEliminar, confirmarEliminar, eliminando,
  } = useTesoreriaCuentasController();
  // Sentry JAVASCRIPT-REACT-3S/3T: sólo administradores y tesorero pueden
  // escribir en `cuentas_bancarias` (RLS). El contador sólo consulta.
  const { canAdminCuentasBancarias, canCapturarMovimientoBancario } = usePermissions();
  const saldosQ = useSaldosCuentas();
  const [openTraspaso, setOpenTraspaso] = useState(false);
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const cerrarDialog = (v: boolean) => { if (!v) setFechaInvalida(false); setOpen(v); };
  const cuentasTraspaso = cuentasActivasParaTraspaso(cuentas);
  const traspasoProps = { cantidad: cuentasTraspaso.length, cargando: isLoading, error: isError,
    puedeAdministrar: canAdminCuentasBancarias, onAbrir: () => setOpenTraspaso(true) };

  return (
    <PageContainer>
      <PageHeader
        title="Cuentas bancarias"
        description={
          canAdminCuentasBancarias
            ? "Alta y administración de cuentas para conciliación"
            : "Consulta de cuentas para conciliación (sólo administradores y tesorería pueden editarlas)"
        }
        actions={
          <div className="flex items-center gap-2">
            {canCapturarMovimientoBancario && (
              <TraspasoCuentasAction {...traspasoProps} />
            )}
            {canAdminCuentasBancarias ? (
              <Button onClick={() => setOpen(true)}>
                <Plus className="h-4 w-4 mr-2" /> Nueva cuenta
              </Button>
            ) : null}
          </div>
        }
      />


      {canCapturarMovimientoBancario && <AvisoTraspasoRequisitos {...traspasoProps} />}
      {isLoading || isError ? (
        <AsyncBoundary
          isLoading={isLoading}
          isError={isError}
          onRetry={refetch}
          skeleton={<KpiGridSkeleton count={3} heightClass="h-32" desktopCols={3} />}
          errorTitle="No se pudieron cargar las cuentas bancarias"
        >
          {null}
        </AsyncBoundary>
      ) : cuentas.length === 0 ? (
        <Card><CardContent className="p-6">
          <EmptyStateInline
            icon={Landmark}
            message={canAdminCuentasBancarias ? "Aún no hay cuentas." : "Aún no hay cuentas registradas."}
            hint={canAdminCuentasBancarias ? "Crea la primera cuenta bancaria para comenzar la conciliación." : "Solicita a un administrador o a Tesorería que registre una cuenta bancaria."}
            action={canAdminCuentasBancarias ? { label: "Nueva cuenta", onClick: () => setOpen(true) } : undefined}
          />
        </CardContent></Card>
      ) : (
        <>
        {saldosQ.isError && (
          <ErrorStateInline
            title="No se pudieron consultar los saldos actuales"
            message="La información de las cuentas y sus saldos iniciales sigue disponible."
            onRetry={() => void saldosQ.refetch()}
            retrying={saldosQ.isFetching}
          />
        )}
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
          {cuentas.map((c) => (
            <CuentaBancariaCard
              key={c.id}
              cuenta={c}
              saldoActual={saldosQ.isError ? undefined : saldosQ.data?.find((s) => s.id === c.id)?.saldo}
              cargandoSaldo={saldosQ.isLoading}
              canAdmin={canAdminCuentasBancarias}
              onEditar={canAdminCuentasBancarias ? solicitarEditar : undefined}
              onEliminar={solicitarEliminar}
            />
          ))}
        </div>
        </>
      )}

      <FormDialogShell
        open={open}
        onOpenChange={cerrarDialog}
        icon={Landmark}
        title={editTarget ? `Editar cuenta · ${editTarget.alias}` : "Nueva cuenta bancaria"}
        description={
          editTarget
            ? "Corrige los datos de la cuenta. El saldo inicial y su fecha de corte afectan los saldos y la conciliación."
            : "Captura los datos de la nueva cuenta bancaria para conciliación."
        }
        size="lg"
        // EC-13: cerrar con ESC/clic fuera con captura iniciada pide confirmación.
        isDirty={isDirty}
        busy={submitting}
        footer={
          <FormDialogFooterActions
            cancel={<FormDialogCancelarBoton onCancelar={() => cerrarDialog(false)} disabled={submitting} />}
            primary={<Button type="button" onClick={submit} loading={submitting} disabled={fechaInvalida}>Guardar</Button>}
          />
        }
      >
        <NuevaCuentaFormFields form={form} setField={setField} monedaBloqueada={monedaBloqueada} onFechaInvalida={setFechaInvalida} />
        {avisoRecalculo && (
          <Alert variant="warning">
            <AlertDescription>
              Al guardar se recalculará el saldo de la cuenta y la conciliación con el nuevo
              saldo inicial y su fecha de corte. Los movimientos y pagos registrados no cambian.
            </AlertDescription>
          </Alert>
        )}
      </FormDialogShell>

      <DialogTraspasoCuentas
        open={openTraspaso}
        onOpenChange={setOpenTraspaso}
        cuentas={cuentasTraspaso}
      />

      <ConfirmActionDialog
        open={!!deleteTarget}
        onOpenChange={(v) => { if (!v) cancelarEliminar(); }}
        title={deleteTarget ? `¿Eliminar cuenta "${deleteTarget.alias}"?` : "¿Eliminar cuenta?"}
        description="La cuenta se dará de baja y dejará de aparecer en conciliación. No se borrará físicamente ni se eliminarán sus movimientos registrados."
        confirmLabel="Eliminar cuenta"
        variant="destructive"
        isPending={eliminando}
        onConfirm={confirmarEliminar}
      />
    </PageContainer>

  );
}
