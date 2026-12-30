import { Link } from "react-router";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useConsolidacionEmbarque } from "../hooks/useConsolidacionEmbarque";

export function AvisoConsolidacion({ org, id }: { org: string; id: string }) {
  const consulta = useConsolidacionEmbarque(org, id);
  if (consulta.isError) return <Alert variant="warning">
    <AlertDescription>No se pudo comprobar si el expediente se consolidó.
      <Button type="button" variant="link" size="sm" onClick={() => void consulta.refetch()}>Reintentar</Button>
    </AlertDescription>
  </Alert>;
  if (!consulta.data) return null;
  const { cancelado, relacionado } = consulta.data;
  return (
    <Alert variant="info">
      <AlertTitle>{cancelado ? "Cancelado por duplicidad" : "Expediente consolidado"}</AlertTitle>
      <AlertDescription>
        {cancelado ? "La operación se conserva en " : "El expediente cancelado por duplicidad es "}
        <Link className="font-medium text-primary underline" to={"/embarques/" + relacionado.id}>{relacionado.folio}</Link>.
      </AlertDescription>
    </Alert>
  );
}
