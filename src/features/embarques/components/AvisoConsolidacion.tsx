import { Link } from "react-router";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { useConsolidacionEmbarque } from "../hooks/useConsolidacionEmbarque";
import { FusionDocumentalButton } from "./FusionDocumentalButton";

export function AvisoConsolidacion({ org, id, consulta, puedeFusionar = false }: {
  org: string;
  id: string;
  consulta: ReturnType<typeof useConsolidacionEmbarque>;
  puedeFusionar?: boolean;
}) {
  if (consulta.isError) return <Alert variant="warning">
    <AlertDescription>No se pudo comprobar si el expediente se consolidó.
      <Button type="button" variant="link" size="sm" onClick={() => void consulta.refetch()}>Reintentar</Button>
    </AlertDescription>
  </Alert>;
  if (!consulta.data) return consulta.isSuccess && puedeFusionar ? <FusionDocumentalButton key={id} org={org} id={id} /> : null;
  const { cancelado, relacionado, modalidad } = consulta.data;
  const titulo = cancelado
    ? modalidad ? `Antecedente de fusión ${modalidad}` : "Cancelado por duplicidad"
    : "Expediente consolidado";
  const descripcion = cancelado
    ? "La operación se conserva en "
    : modalidad ? `El antecedente de la fusión ${modalidad} es ` : "El expediente cancelado por duplicidad es ";
  return (
    <Alert variant="info">
      <AlertTitle>{titulo}</AlertTitle>
      <AlertDescription>
        {descripcion}
        <Link className="font-medium text-primary underline" to={"/embarques/" + relacionado.id}>{relacionado.folio}</Link>.
      </AlertDescription>
    </Alert>
  );
}
