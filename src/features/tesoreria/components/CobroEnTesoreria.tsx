import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@/constants/routes";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { useOrgFilter } from "@/hooks/shared/useOrgFilter";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";
import { esUuid } from "@/lib/esUuid";
import { useCuentasBancarias } from "../hooks/useTesoreriaCuentas";
import { DetallePagoSheet } from "./DetallePagoSheet";
import { useAbonosFactura, type ReferenciaAbono } from "../hooks/useAbonosFactura";

interface Props {
  org: string;
  folio: string;
  pago: string;
  factura?: string;
  cuenta?: string | null;
  lote?: string | null;
  referencias?: readonly ReferenciaAbono[];
  revision?: boolean;
}

export function CobroEnTesoreria(props: Props) {
  const { role } = usePermissions();
  const { orgListo, organizationId } = useOrgFilter();
  if (!orgListo || !organizationId || props.org !== organizationId || !hasRouteAccess(role, ROUTES.TESORERIA_PAGOS)) return null;
  return <Ficha key={JSON.stringify([props.org, role, props.pago, props.lote, props.cuenta])} {...props} />;
}

function Vinculo({ org, pago, factura, referencias }: Pick<Props, "org" | "pago" | "factura"> & { referencias: readonly ReferenciaAbono[] }) {
  const estado = useAbonosFactura(org, pago, referencias);
  if (!estado) return null;
  const retorno = esUuid(factura) && esUuid(pago) ? { from: "/facturacion/" + factura + "?tab=cobros#cobro-" + pago } : undefined;
  return <>
    <p>{estado.texto}</p>
    {"href" in estado && estado.href && <Link to={estado.href} state={retorno}
      className="mr-3 inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-2 md:min-h-8">
      Revisar abono
    </Link>}
  </>;
}

function Origen({ org, folio, pago, factura, cuenta, lote, referencias }: Props) {
  const cuentas = useCuentasBancarias(false);
  const banco = cuentas.isSuccess && cuentas.data.find(c => c.id === cuenta && c.organization_id === org);
  const ref = referencias?.find(r => r.id === pago && r.cuenta === cuenta);
  const anterior = banco && ref && ref.fecha < banco.fecha_saldo_inicial;
  const validas = cuentas.isSuccess && referencias?.filter(r => cuentas.data.some(c =>
    c.organization_id === org && c.id === r.cuenta && c.activa && c.moneda === r.moneda && r.fecha >= c.fecha_saldo_inicial));
  return <>
    <p className="text-muted-foreground">{folio}{banco && ` · ${banco.alias || banco.banco}`}{lote && " · En lote"}</p>
    {anterior && <p>Anterior a la apertura de la cuenta. Revisa el cobro existente.</p>}
    {ref && validas && validas.includes(ref) && !lote &&
      <Vinculo org={org} pago={pago} factura={factura} referencias={validas} />}
  </>;
}

function Ficha(props: Props) {
  const { pago, lote, revision } = props;
  const [abierto, abrir] = useState(false);
  const ficha = useRef<HTMLDivElement>(null);
  const anchor = revision ? undefined : "cobro-" + pago;
  useEffect(() => {
    function enfocarCobro() {
      if (!anchor || window.location.hash !== "#" + anchor || !ficha.current) return;
      ficha.current.scrollIntoView?.({ block: "center" });
      ficha.current.focus({ preventScroll: true });
    }
    enfocarCobro();
    window.addEventListener("hashchange", enfocarCobro);
    return () => window.removeEventListener("hashchange", enfocarCobro);
  }, [anchor]);
  return <div id={anchor} ref={ficha} tabIndex={-1} data-no-row-nav className="rounded-md target:bg-accent target:ring-2 target:ring-ring min-w-0 whitespace-normal break-words text-body-sm" onClick={e => e.stopPropagation()}>
    <Origen {...props} />
    <Button type="button" variant="link" size="sm" className="h-auto min-h-11 whitespace-normal p-0 text-left md:min-h-8"
      aria-haspopup="dialog" onClick={() => abrir(true)}>
      {lote ? "Ver lote en Tesorería" : revision ? "Revisar cobro" : "Ver cobro en Tesorería"}
    </Button>
    {abierto && <DetallePagoSheet ref_pago={lote ? { tipo: "lote_cobro", id: lote } : { tipo: "cobro", id: pago }}
      onOpenChange={abrir} />}
  </div>;
}
