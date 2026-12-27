import { lazy, Suspense, useState, type ReactNode } from "react";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";
import { notaCobro, type CobroVigente } from "../domain/cobroVigente";

const AntecedenteCobro = lazy(async () => ({
  default: (await import("@/features/facturacion")).AntecedenteCobro,
}));

function OrigenComprobado({ cobro, anterior }: { cobro: CobroVigente; anterior: string }) {
  const { role } = usePermissions();
  if (!hasRouteAccess(role, `/facturacion/${cobro.factura}`)) return null;
  return <Suspense fallback={null}>
    <AntecedenteCobro factura={cobro.factura} pago={cobro.pago} anterior={anterior} />
  </Suspense>;
}

export function ConceptoCobro({ cobro, concepto, children }: {
  cobro?: CobroVigente; concepto: string | null; children: ReactNode;
}) {
  const [abierto, mostrar] = useState(false);
  if (!cobro) return children;
  return <div className="min-w-0 whitespace-normal [overflow-wrap:anywhere]">
    <p className="font-medium">{cobro.folio} · {cobro.cliente}</p>
    {(concepto || cobro.anterior) && <details className="text-body-sm text-muted-foreground"
      onToggle={e => mostrar(e.currentTarget.open)}>
      <summary className="cursor-pointer py-1 text-primary underline underline-offset-4">
        {cobro.anterior ? "Ver antecedente" : "Ver concepto original"}
      </summary>
      {abierto && cobro.anterior && <OrigenComprobado cobro={cobro} anterior={cobro.anterior} />}
      {concepto && <p>Concepto original · {concepto}</p>}
      {cobro.anterior && <p>Pago anterior · <span className="font-mono">{cobro.anterior}</span></p>}
    </details>}
  </div>;
}

export function NotaPago({ notas, compacto = false }: { notas: string; compacto?: boolean }) {
  const { anterior, texto } = notaCobro(notas);
  return <>
    {texto && <span className="block">{texto}</span>}
    {anterior && (compacto ? <span>Pago reasignado</span> :
      <details className="text-body-sm text-muted-foreground">
        <summary className="cursor-pointer py-1">Pago reasignado · Ver nota original</summary>
        <p className="[overflow-wrap:anywhere]">{notas}</p>
      </details>)}
  </>;
}
