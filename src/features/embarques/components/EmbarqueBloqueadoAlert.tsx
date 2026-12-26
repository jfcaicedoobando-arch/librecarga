import { Lock } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { PageContainer } from "@/components/shared/PageContainer";

interface Props {
  estado: string | null | undefined;
  expediente: string | null | undefined;
  onVolver: () => void;
}

export function EmbarqueBloqueadoAlert({ estado, expediente, onVolver }: Props) {
  const esCancelado = (estado ?? "").toLowerCase() === "cancelado";
  return (
    <PageContainer className="max-w-xl">
      <Alert variant="warning">
        <Lock className="h-4 w-4" />
        <AlertTitle>{esCancelado ? "Embarque cancelado" : "Embarque cerrado"}</AlertTitle>
        <AlertDescription className="space-y-3">
          <p>
            {esCancelado
              ? `El expediente ${expediente} está cancelado, por lo que sus datos ya no se pueden editar.`
              : `El expediente ${expediente} está cerrado, por lo que sus datos ya no se pueden editar. Un administrador debe reabrirlo desde la pestaña «Cierre» del detalle para volver a modificarlo.`}
          </p>
          <Button variant="outline" size="sm" onClick={onVolver}>
            Ir al detalle del embarque
          </Button>
        </AlertDescription>
      </Alert>
    </PageContainer>
  );
}
