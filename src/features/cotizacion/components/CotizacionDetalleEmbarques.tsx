import { StatusBadge } from "@/components/shared/StatusBadge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Link } from "react-router";
import { formatDate } from "@/lib/formatters";
import { labelExpediente } from "@/lib/domain/labelExpediente";

interface EmbarqueVinculado {
  id: string;
  expediente: string | null;
  estado: string;
  created_at: string;
}

interface Props {
  embarques: EmbarqueVinculado[];
  cotizacionEstado: string;
  /**
   * v13.823.336 — ¿el puesto de quien mira puede generar el embarque? Sin este
   * permiso no se le explica cómo usar un botón que no existe para él, y el
   * texto distingue "no hay embarques" de "existe pero no lo puedes ver".
   */
  puedeCrearEmbarque?: boolean;
  puedeVerEmbarque?: boolean;
}

export function CotizacionDetalleEmbarques({
  embarques, cotizacionEstado, puedeCrearEmbarque = false, puedeVerEmbarque = true,
}: Props) {
  // Mostrar la tarjeta cuando hay embarques vinculados, o cuando la cotización
  // ya está "En operación" / "Cerrada" para indicar que debería haberlos.
  const estadoSugiereEmbarque = cotizacionEstado === "En operación" || cotizacionEstado === "Cerrada";
  if (embarques.length === 0 && !estadoSugiereEmbarque) return null;

  return (
    <Card>
      <CardHeader><CardTitle>Embarques Generados</CardTitle></CardHeader>
      <CardContent>
        {embarques.length === 0 ? (
          <p className="text-body text-muted-foreground">
            Esta cotización aparece como <strong>{cotizacionEstado}</strong>, pero aquí no
            se muestra ningún embarque.{" "}
            {puedeCrearEmbarque ? (
              <>
                Si aún no lo generas, usa la acción <em>Crear embarque</em> del encabezado.
              </>
            ) : (
              <>
                Puede que ya exista y que tu puesto no tenga permiso para consultarlo:
                pide a operaciones el número de expediente.
              </>
            )}
          </p>
        ) : (
          <div className="space-y-2">
            {embarques.map((emb) => {
              const folio = labelExpediente(emb.expediente, emb.id);
              const contenido = (
                <>
                  <span className={puedeVerEmbarque ? "font-medium text-primary" : "font-medium text-foreground"}>
                    {folio}
                  </span>
                  <div className="flex items-center gap-3">
                    <StatusBadge domain="embarque" status={emb.estado} />
                    <span className="text-body text-muted-foreground">{formatDate(emb.created_at)}</span>
                  </div>
                </>
              );
              if (!puedeVerEmbarque) {
                return (
                  <div key={emb.id} className="flex items-center justify-between p-3 border rounded-md">
                    {contenido}
                  </div>
                );
              }
              return (
                // Link semántico: navegable con teclado (Enter) y con foco visible.
                <Link
                  key={emb.id}
                  to={`/embarques/${emb.id}`}
                  aria-label={`Abrir embarque ${folio} (${emb.estado})`}
                  className="flex items-center justify-between p-3 border rounded-md hover:bg-muted/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  {contenido}
                </Link>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
