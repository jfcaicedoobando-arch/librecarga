import { AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { DocumentoEmbarqueRow } from "@/features/embarques/hooks";

export function DocumentosProgresoBadges({
  documentos,
  faltantesCount = 0,
  sinVerificar,
}: {
  documentos: DocumentoEmbarqueRow[];
  faltantesCount?: number;
  sinVerificar?: boolean;
}) {
  if (sinVerificar) return null;
  if (documentos.length === 0) {
    return faltantesCount > 0 ? (
      <Badge variant="warning" className="tabular-nums">{faltantesCount} pendiente(s)</Badge>
    ) : null;
  }
  const aplicables = documentos.filter((d) => d.estado !== "No aplica");
  const cargados = aplicables.filter((d) => !!d.archivo).length;
  const pendientes = Math.max(aplicables.length - cargados, faltantesCount);
  return (
    <>
      <Badge variant="secondary" className="tabular-nums">{cargados}/{aplicables.length} cargados</Badge>
      {pendientes > 0 && <Badge variant="warning" className="tabular-nums">{pendientes} pendiente(s)</Badge>}
    </>
  );
}

interface Props {
  docsFaltantes: string[];
  siguienteEstado?: string | null;
  sinVerificar?: boolean;
}

/**
 * Muestra los documentos requeridos que aún faltan según `embarque_docs_faltantes`,
 * sincronizado con el badge de la pestaña Documentos y el checklist de Cierre.
 */
export function DocumentosFaltantesChecklist({ docsFaltantes, siguienteEstado, sinVerificar }: Props) {
  if (sinVerificar || docsFaltantes.length === 0) return null;

  return (
    <div
      data-testid="docs-faltantes-checklist"
      className="border-b bg-warning/10 px-4 py-3 text-body-sm"
    >
      <div className="flex flex-wrap items-center gap-2 font-medium text-foreground">
        <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden="true" />
        <span>
          {siguienteEstado
            ? `Documentos requeridos pendientes para avanzar a ${siguienteEstado}`
            : "Documentos requeridos pendientes"}
        </span>
        <Badge variant="warning" className="tabular-nums">
          {docsFaltantes.length} pendiente(s)
        </Badge>
      </div>
      <ul className="mt-2 grid gap-1 pl-6 list-disc text-muted-foreground sm:grid-cols-2">
        {docsFaltantes.map((nombre) => (
          <li key={nombre} className="text-foreground/90">
            {nombre}
          </li>
        ))}
      </ul>
    </div>
  );
}
