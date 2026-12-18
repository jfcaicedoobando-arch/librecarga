import { Link } from "react-router";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useAlmacenajeOperacion } from "../hooks/useAlmacenajeOperacion";

export function AlmacenajeCierreResumen({ embarqueId }: { embarqueId: string }) {
  const { data, isLoading, isError } = useAlmacenajeOperacion(embarqueId);
  if (isLoading) return <p role="status" className="text-body-sm text-muted-foreground">Revisando almacenaje…</p>;
  if (isError) return <Alert variant="warning"><AlertTitle>No se pudo revisar el almacenaje</AlertTitle></Alert>;
  if (!data) return null;
  const s = data.servicio;
  const faltantes = [!s.fecha_ingreso_real && "ingreso real", !s.fecha_salida_real && "salida real", !s.cargos_confirmados_at && "cargos confirmados"].filter(Boolean);
  if (faltantes.length === 0) return <Alert variant="default" className="border-success/40"><AlertTitle>Almacenaje completo</AlertTitle>
    <AlertDescription>Ingreso, salida y cargos reales confirmados.</AlertDescription></Alert>;
  return <Alert variant="warning"><AlertTitle>Almacenaje pendiente</AlertTitle>
    <AlertDescription className="flex flex-wrap items-center gap-2">
      <span>Falta confirmar: {faltantes.join(", ")}.</span>
      <Button asChild variant="link" className="h-auto p-0"><Link to="?tab=almacenaje">Ir a Almacenaje</Link></Button>
    </AlertDescription></Alert>;
}
