import { Link } from "react-router";
import { formatDate, formatNumber } from "@/lib/formatters";
import { formatoImporteRevision as monto } from "../domain/import/importesRevision";
import type { ParFx } from "../domain/traspasoHistorico";

const tipoCambio = (valor: number) => formatNumber(valor, { minimumFractionDigits: 2, maximumFractionDigits: 8 });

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
      {efecto && proyectado != null && (
        <dd className="tabular-nums">
          {efecto} · <strong>{monto(proyectado, moneda)}</strong>
          {proyectado < 0 && saldo != null && <span className="block font-medium text-warning" role="status">
            {saldo < 0 ? "Seguirá en negativo" : "Quedará en negativo"}
          </span>}
        </dd>
      )}
      {pendiente != null && <dd className="tabular-nums">
        {pendiente === datos.importe && !datos.movimiento ? "Sin vincular" : `Pendiente de vincular · ${monto(pendiente, moneda)}`}
      </dd>}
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
      {par.tipoCambio != null && par.destino && (par.origen.moneda === par.destino.moneda ?
        <p>Ambas cuentas en {par.origen.moneda}</p> :
        <p className="tabular-nums">Tipo de cambio implícito · <strong>{tipoCambio(par.tipoCambio)} MXN por USD</strong></p>)}
    </div>
  );
}
