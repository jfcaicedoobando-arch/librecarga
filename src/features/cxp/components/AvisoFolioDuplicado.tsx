import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { cxp } from "@/features/cxp/queryKeys";
import { useDebouncedValue } from "@/lib/hooks/useDebouncedValue";
import { buscarFacturaDuplicadaFolio } from "@/features/cxp/services";

interface Props { org: string; proveedor: string; folio: string; fecha: string }

/** La consulta es indicativa. Al guardar se vuelve a verificar la llave completa. */
export function AvisoFolioDuplicado({ org, proveedor, folio, fecha }: Props) {
  const estable = useDebouncedValue(folio);
  const { data, isError } = useQuery({
    queryKey: cxp.duplicadoFolio(org, proveedor, estable, fecha),
    queryFn: () => buscarFacturaDuplicadaFolio(proveedor, estable, fecha, undefined, org),
    enabled: folio === estable,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
  if (folio !== estable) return null;
  if (isError) return <p role="status">No se pudo verificar el folio. Se revisará de nuevo al guardar.</p>;
  if (!data) return null;
  return (
    <div role="alert" className="space-y-1 rounded-md border border-warning/50 bg-warning/5 p-3 text-body-sm break-words">
      <p>Ya hay una factura de este proveedor con el folio <strong>{folio}</strong> y fecha {fecha}.
        {" "}Verifica la factura existente antes de continuar.</p>
      <div className="flex flex-wrap gap-x-4 font-medium underline">
        <Link target="_blank" rel="noopener noreferrer" to={`/compras/facturas/${data.id}`}>
          Ver {data.folio_interno ?? "factura"}
        </Link>
        {data.embarque_id && (
          <Link target="_blank" rel="noopener noreferrer" to={`/embarques/${data.embarque_id}`}>
            Ver expediente {data.embarques?.expediente}
          </Link>
        )}
      </div>
    </div>
  );
}
