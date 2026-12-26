import { Suspense } from "react";
import { PagoOrigenBancario } from "@/features/tesoreria";
import { ROUTES } from "@/constants/routes";
import { Link } from "react-router";
import { esUuid } from "@/lib/esUuid";
import { formatDate, formatTipoCambio } from "@/lib/formatters";
import { money, type Detail } from "./bridge";

export function BankLinks({ org, data, company }: { org: string; data: Detail; company?: string }) {
  const month = /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(data.date) ? data.date.slice(0, 7) : "";
  const bank = esUuid(data.bankId) && month ? data.bankId : null;
  const fallback = bank && <Link className="inline-flex min-h-11 items-center text-primary underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0"
    to={ROUTES.TESORERIA_CONCILIACION + "?cuenta=" + bank + "&mes=" + month}>Revisar cuenta y periodo en Tesorería</Link>;
  return <>
      {company && bank && data.kind === "payment" && data.source && esUuid(data.source) && data.state !== "cancelled"
        ? <Suspense fallback={fallback}>
          <PagoOrigenBancario org={org} pago={data.source} cuenta={bank} alternativa={fallback} />
        </Suspense>
        : fallback}
      {company && bank && <a className="inline-flex min-h-11 w-fit items-center rounded-md bg-primary px-3 py-2 font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0" target="_blank" rel="noopener noreferrer"
        href={"https://librepaq.com/integraciones/librecarga?" + new URLSearchParams({
          empresaBanco: company, mesBanco: month, cuentaOrigen: bank,
        })}>Consultar estado en LibrePaq · {month} (otra pestaña)</a>}
  </>;
}

export function References({ data }: { data: Detail }) {
  const technical = data.uuid || data.relatedUuid || data.bankId || esUuid(data.reference) || data.applications?.length;
  return <>
      {!!technical && <details className="mt-1">
        <summary className="flex min-h-11 cursor-pointer items-center py-2 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0">Referencias y aplicaciones</summary>
        {esUuid(data.reference) && <p className="font-mono">Referencia {data.reference}</p>}
        {data.uuid && <p className="font-mono">UUID {data.uuid}</p>}
        {data.relatedUuid && <p className="font-mono">Relacionado con {data.relatedUuid}</p>}
        {data.bankId && <p className="font-mono">Cuenta {data.bankId}</p>}
        {data.applications?.map((part) => (
          <p key={part.id} className="font-mono tabular-nums">Aplicación {part.uuid || part.id} · {money(part.applied, part.currency)}</p>
        ))}
      </details>}
  </>;
}

export function Amount({ data }: { data: Detail }) {
  return (
      <p className="tabular-nums">{[formatDate(data.date), !esUuid(data.reference) && data.reference, money(data.amount, data.currency),
        (data.currency !== "MXN" || (data.rate != null && data.rate !== 1)) && "TC " + (data.rate == null ? "N/D" : formatTipoCambio(data.rate))].filter(Boolean).join(" · ")}</p>
  );
}
