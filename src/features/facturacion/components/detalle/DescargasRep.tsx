import { FacturaDownloadButton } from "../FacturaDownloadButton";

interface Props {
  pagoId: string;
  uuid: string;
  tipo: "original" | "sustituto";
  folio?: string | null;
}

export function DescargasRep({ pagoId, uuid, tipo, folio }: Props) {
  const etiquetaRep = folio ? `${tipo} ${folio}` : tipo;
  return <span role="group" aria-label={`Archivos del REP ${etiquetaRep}`} className="inline-flex flex-wrap gap-1.5">
    {(["xml", "pdf"] as const).map(kind => <FacturaDownloadButton key={kind}
      kind={kind} stored={null} pagoId={pagoId} uuidRep={uuid} etiquetaRep={etiquetaRep} />)}
  </span>;
}

export function DocumentoRep({ titulo, ...props }: Props & { titulo: string }) {
  return <div>
    <dt className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-muted-foreground">{titulo}</span>
      <DescargasRep {...props} />
    </dt>
    <dd className="mt-1 select-all wrap-anywhere font-mono text-label">{props.uuid}</dd>
  </div>;
}
