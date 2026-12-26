import { Alert, AlertDescription } from "@/components/ui/alert";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import type { useFacturaManualForm } from "@/features/facturacion/hooks/useFacturaManualForm";

type ClienteFormProps = Pick<
  ReturnType<typeof useFacturaManualForm>,
  "clientes" | "consultaClientes" | "cliente" | "clienteIncompleto" | "onClienteChange"
>;

export function ClienteFacturaManualFields({
  clientes, consultaClientes, cliente, clienteIncompleto, onClienteChange,
}: ClienteFormProps) {
  return (
    <FormDialogSection flat title="Información del cliente">
      <div className="space-y-2">
        <Label htmlFor="factura-manual-cliente">Cliente *</Label>
        <Select value={cliente?.id ?? ""} onValueChange={onClienteChange} disabled={consultaClientes.isLoading || consultaClientes.isError}>
          <SelectTrigger id="factura-manual-cliente">
            <SelectValue placeholder={consultaClientes.isLoading ? "Consultando clientes…" : "Selecciona un cliente"} />
          </SelectTrigger>
          <SelectContent>
            {clientes.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.nombre} {c.rfc ? <>· <span className="font-mono">{c.rfc}</span></> : "· sin RFC"}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {consultaClientes.isError ? (
          <ErrorStateInline
            title="No se pudieron consultar los clientes"
            message="Reintenta para continuar con los conceptos ya capturados."
            onRetry={() => void consultaClientes.refetch()}
            retrying={consultaClientes.isFetching}
          />
        ) : !consultaClientes.isLoading && clientes.length === 0 ? (
          <EmptyStateInline message="No hay clientes disponibles." density="compact" />
        ) : null}
        {clienteIncompleto && (
          <Alert variant="destructive">
            <AlertDescription>
              Este cliente no tiene datos fiscales completos (RFC, CP y régimen).
              Puedes guardar borrador, pero no podrás timbrar hasta completarlos en el detalle del cliente.
            </AlertDescription>
          </Alert>
        )}
      </div>
    </FormDialogSection>
  );
}
