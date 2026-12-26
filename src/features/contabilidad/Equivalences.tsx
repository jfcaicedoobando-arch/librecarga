import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { bridge, type Catalog } from "./bridge";
import { bridgeKeys } from "./queryKeys";
import { catalogSummary } from "./catalogSummary";

export function Equivalences({ org }: { org: string }) {
  const catalog = useQuery({
    queryKey: bridgeKeys.catalogs(org),
    queryFn: () => bridge<Catalog>(org, "catalogs"),
    select: catalogSummary,
    retry: false,
  });
  if (catalog.error) return (
    <div className="space-y-2">
      <p role="alert" className="text-body-sm text-destructive">{catalog.error.message}</p>
      <Button variant="outline" onClick={() => void catalog.refetch()}>Reintentar consulta de equivalencias</Button>
    </div>
  );
  if (!catalog.data) return <p role="status">Consultando cuentas…</p>;
  const { accounts, segments, parties, mappings } = catalog.data;
  return (
    <section className="space-y-3">
      <p>{accounts} cuentas afectables · {parties} terceros · {segments} segmentos</p>
      <p className="text-muted-foreground text-body-sm">
        El contador configura las equivalencias en LibrePaq, dentro de Integraciones → LibreCarga.
      </p>
      <dl>
        {mappings.map(({ key, target }) => (
          <div key={key} className="flex flex-wrap justify-between gap-3 border-b py-3">
            <dt className="break-all">{key}</dt>
            <dd>{target ? target.code + " · " + target.name : "Revisar destino"}</dd>
          </div>
        ))}
      </dl>
      {!mappings.length && <p>Falta configurar equivalencias.</p>}
    </section>
  );
}
