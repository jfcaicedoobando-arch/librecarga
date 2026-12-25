/** Tarjeta "Saldo a favor (anticipos)" en el detalle del proveedor. */
import { useState } from "react";
import { HandCoins, Plus } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/shared/Hint";
import { formatCurrency } from "@/lib/formatters";
import { formatDate } from "@/lib/formatters/dates";
import { useAnticiposDisponibles } from "@/features/anticipos-proveedor/hooks/useAnticiposDisponibles";
import { RegistrarAnticipoDialog } from "./RegistrarAnticipoDialog";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";

interface Props {
  proveedorId: string;
  proveedorNombre: string;
  canEdit: boolean;
  deshabilitarRegistro?: boolean;
  motivoDeshabilitado?: string;
}

export function ProveedorAnticiposCard({
  proveedorId,
  proveedorNombre,
  canEdit,
  deshabilitarRegistro = false,
  motivoDeshabilitado,
}: Props) {
  const [open, setOpen] = useState(false);
  const { data: anticipos, porMoneda, isLoading, isError, isFetching, refetch } = useAnticiposDisponibles(proveedorId);
  const botonRegistrar = (
    <Button size="sm" variant="outline" disabled={deshabilitarRegistro} onClick={() => setOpen(true)}>
      <Plus className="mr-2 h-4 w-4" /> Registrar anticipo
    </Button>
  );

  return (
    <>
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 py-4">
          <CardTitle className="flex items-center gap-2">
            <HandCoins className="h-4 w-4 text-accent" />
            Saldo a favor (anticipos)
          </CardTitle>
          {canEdit && (
            deshabilitarRegistro && motivoDeshabilitado ? (
              <Hint label={motivoDeshabilitado}>
                <span className="inline-flex">{botonRegistrar}</span>
              </Hint>
            ) : botonRegistrar
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {isLoading ? (
            <EmptyStateInline loading message="Cargando anticipos…" className="py-2" />
          ) : isError ? (
            <ErrorStateInline
              title="No se pudo consultar el saldo a favor"
              message="Reintenta la consulta de los anticipos de este proveedor."
              onRetry={() => void refetch()}
              retrying={isFetching}
            />
          ) : anticipos.length === 0 ? (
            <EmptyStateInline
              icon={HandCoins}
              message="Sin anticipos pendientes de aplicar. Registra uno cuando el proveedor pida el pago antes de la factura."
            />
          ) : (
            <>
              <div className="flex flex-wrap gap-4">
                {porMoneda.map((m) => (
                  <div key={m.moneda}>
                    <p className="text-overline">{m.moneda}</p>
                    <p className="text-kpi tabular-nums">
                      {formatCurrency(m.disponible, m.moneda)}
                    </p>
                  </div>
                ))}
              </div>
              <ul className="divide-y divide-border text-body-sm">
                {anticipos.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="text-muted-foreground">
                      {formatDate(a.fecha_anticipo)}
                      {a.referencia ? ` · Ref. ${a.referencia}` : ""}
                    </span>
                    <span className="font-medium tabular-nums">
                      {formatCurrency(a.disponible, a.moneda)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </CardContent>
      </Card>

      <RegistrarAnticipoDialog
        open={open}
        onOpenChange={setOpen}
        proveedorIdInicial={proveedorId}
        proveedorNombreInicial={proveedorNombre}
      />
    </>
  );
}
