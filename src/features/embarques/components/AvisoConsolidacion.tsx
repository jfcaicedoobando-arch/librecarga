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
  const documental = modalidad === "documental";
  return (
    <Alert variant="info">
      <AlertTitle>{cancelado ? (documental ? "Antecedente de fusión documental" : "Cancelado por duplicidad") : "Expediente consolidado"}</AlertTitle>
      <AlertDescription>
        {cancelado ? "La operación se conserva en " : documental ? "El antecedente documental es " : "El expediente cancelado por duplicidad es "}
        <Link className="font-medium text-primary underline" to={"/embarques/" + relacionado.id}>{relacionado.folio}</Link>.
      </AlertDescription>
    </Alert>
  );
}
