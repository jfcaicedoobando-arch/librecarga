import type { ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import { ROUTES } from "@/constants/routes";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";

function Consulta({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer"
      className="inline-flex min-h-11 items-center gap-1 rounded-sm font-medium text-primary underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-8">
      {children}
      <ExternalLink aria-hidden className="size-4 shrink-0" />
      <span className="sr-only"> (abre otra pestaña)</span>
    </a>
  );
}

export function AyudaApunte({ cargo, fecha, captura }: { cargo: boolean; fecha?: string; captura?: ReactNode }) {
  const { role, canCapturarMovimientoBancario } = usePermissions();
  const pagos = cargo ? ROUTES.COMPRAS_PAGOS : ROUTES.TESORERIA_PAGOS;
  const pendientes = cargo ? ROUTES.COMPRAS_POR_PAGAR : ROUTES.CARTERA;
  const filtros = new URLSearchParams();
  if (!cargo) filtros.set("vista", "recibidos");
  if (fecha) {
    filtros.set("desde", fecha);
    filtros.set("hasta", fecha);
  }
  return (
    <details className="border-t pt-2 text-body-sm">
      <summary className="min-h-11 cursor-pointer rounded-sm py-2 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-8">
        {cargo ? "¿Falta un pago?" : "¿Falta un cobro?"}
      </summary>
      <div className="space-y-2">
        <p>Revisa si el {cargo ? "pago" : "cobro"} ya existe. Si no aparece en la fecha del banco, amplía el rango de fechas.</p>
        <div className="flex flex-wrap gap-x-4">
          {hasRouteAccess(role, pagos) && (
            <Consulta href={filtros.size ? `${pagos}?${filtros}` : pagos}>
              {cargo ? "Revisar pagos a proveedores" : "Revisar cobros recibidos"}
            </Consulta>
          )}
          {hasRouteAccess(role, pendientes) && (
            <Consulta href={pendientes}>{cargo ? "Ver facturas por pagar" : "Revisar cobranza"}</Consulta>
          )}
        </div>
        <p>Si falta el desglose, marca «En aclaración», explica qué comprobante falta y elige «Guardar aclaración».</p>
        {canCapturarMovimientoBancario && captura && (
          <div className="space-y-2 rounded-md border bg-muted/30 p-3">
            <p>Crear un movimiento manual puede duplicar el {cargo ? "cargo" : "abono"}. Antes confirma que no esté en el auxiliar.</p>
            {captura}
          </div>
        )}
      </div>
    </details>
  );
}
