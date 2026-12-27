import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@/constants/routes";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { useOrgFilter } from "@/hooks/shared/useOrgFilter";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";
import { useCuentasBancarias } from "../hooks/useTesoreriaCuentas";
import { DetallePagoSheet } from "./DetallePagoSheet";

interface Props {
  org: string;
  folio: string;
  pago: string;
  cuenta?: string | null;
  lote?: string | null;
}

export function CobroEnTesoreria(props: Props) {
  const { role } = usePermissions();
  const { orgListo, organizationId } = useOrgFilter();
  if (!orgListo || !organizationId || props.org !== organizationId || !hasRouteAccess(role, ROUTES.TESORERIA_PAGOS)) return null;
  return <Ficha key={JSON.stringify([props.org, role, props.pago, props.lote])} {...props} />;
}

function Ficha({ org, folio, pago, cuenta, lote }: Props) {
  const [abierto, abrir] = useState(false);
  const cuentas = useCuentasBancarias(false);
  const banco = cuentas.isSuccess && cuentas.data.find(c => c.id === cuenta && c.organization_id === org);
  return <div data-no-row-nav className="min-w-0 whitespace-normal break-words text-body-sm" onClick={e => e.stopPropagation()}>
    <p className="text-muted-foreground">{folio}{banco && ` · ${banco.alias || banco.banco}`}{lote && " · En lote"}</p>
    <Button type="button" variant="link" size="sm" className="h-auto min-h-11 whitespace-normal p-0 text-left md:min-h-8"
      aria-haspopup="dialog" onClick={() => abrir(true)}>
      {lote ? "Ver lote en Tesorería" : "Ver cobro en Tesorería"}
    </Button>
    {abierto && <DetallePagoSheet ref_pago={lote ? { tipo: "lote_cobro", id: lote } : { tipo: "cobro", id: pago }}
      onOpenChange={abrir} />}
  </div>;
}
