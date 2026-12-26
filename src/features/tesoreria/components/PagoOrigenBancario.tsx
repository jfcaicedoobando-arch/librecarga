import type { ReactNode } from "react";
import { Link } from "react-router";
import { useOrigenBancario } from "../hooks/useOrigenBancario";
import { useVinculosPdfPorMovimiento } from "../hooks/useVinculosPdfPorMovimiento";

interface Props { org: string; pago: string; cuenta: string; alternativa: ReactNode }

export function PagoOrigenBancario(props: Props) {
  const { cuenta, alternativa } = props;
  const info = useOrigenBancario(props);
  const enlaces = useVinculosPdfPorMovimiento(info?.movimiento ? [info.movimiento] : []);
  const vinculo = info && enlaces.data?.get(info.movimiento);
  const ruta = vinculo?.href;
  const params = ruta && new URLSearchParams(ruta.split("?")[1]);
  const directa = params && params.get("cuenta") === cuenta && params.has("linea");
  return <>
    {info && <p className="font-medium">{[info.proveedor, info.cuenta].filter(Boolean).join(" · ")}</p>}
    {directa && ruta ? <Link className="inline-flex min-h-11 items-center text-primary underline" to={ruta}>
      Ver evidencia bancaria{vinculo.estado === "parcial" ? " · vínculo parcial" : ""}
    </Link> : alternativa}
  </>;
}
