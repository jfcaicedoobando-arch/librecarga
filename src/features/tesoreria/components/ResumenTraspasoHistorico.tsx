import { Link } from "react-router";
import { formatDate } from "@/lib/formatters";
import { formatoImporteRevision as monto } from "../domain/import/importesRevision";
import type { ParFx } from "../domain/traspasoHistorico";

function Cuenta({ lado, datos, fecha, efecto }: {
  lado: "Salida" | "Entrada"; datos: ParFx["origen"]; fecha: string; efecto?: string;
}) {
  const { moneda, saldo, proyectado, pendiente } = datos;
  const ruta = new URLSearchParams({ cuenta: datos.cuenta, mes: fecha.slice(0, 7), linea: datos.linea });
  return (
    <div className="min-w-0 space-y-1 rounded-md border p-3">
      <dt className="font-medium">{lado} · {datos.alias}</dt>
      <dd className="font-semibold tabular-nums">{monto(datos.importe, moneda)}</dd>
      {saldo != null && <dd className="tabular-nums">Saldo actual · {monto(saldo, moneda)}</dd>}
      {efecto && proyectado != null && <dd className="tabular-nums">
        {efecto} · <strong>{monto(proyectado, moneda)}</strong>
      </dd>}
      {pendiente != null && <dd className="tabular-nums">Pendiente de vincular · {monto(pendiente, moneda)}</dd>}
      {datos.movimiento && <dd>
        <Link className="inline-block py-1 text-primary underline" to={"/tesoreria/conciliacion?" + ruta}>
          Ver línea de {datos.alias}
        </Link>
      </dd>}
    </div>
  );
}

export function ResumenTraspasoHistorico({ par, efecto, abonoSuelto }: { par: ParFx; efecto?: string; abonoSuelto?: boolean }) {
  return (
    <div className="min-w-0 space-y-2 [overflow-wrap:anywhere]">
      <p>{formatDate(par.fecha)} · Referencia <span className="font-mono">{par.referencia || "sin identificar"}</span></p>
      <dl className="grid min-w-0 gap-2 sm:grid-cols-2">
        <Cuenta lado={abonoSuelto ? "Entrada" : "Salida"} datos={par.origen} fecha={par.fecha} efecto={efecto} />
        {par.destino && <Cuenta lado="Entrada" datos={par.destino} fecha={par.fecha} efecto={efecto} />}
      </dl>
      {par.tipoCambio != null && <p className="tabular-nums">Tipo de cambio implícito · <strong>{par.tipoCambio.toFixed(8)} MXN por USD</strong></p>}
    </div>
  );
}
