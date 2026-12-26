/**
 * Tarjeta de registros ligados (p. ej. "Contactos" dentro de una Empresa).
 * Permite navegar, ligar uno existente y quitar el vínculo (no borra el registro).
 */
import { Link } from "react-router";
import { useState } from "react";
import { X } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { useRelacionCrm, useVinculoCrm, type Relacion } from "@/features/crm/hooks/useObjetosCrm";
import type { TipoVinculo } from "@/features/crm/services/vinculosCrm";
import { BuscadorObjetoCrm } from "./BuscadorObjetoCrm";

interface Props {
  titulo: string;
  relacion: Relacion;
  duenoId: string;
  rutaBase: string;
  /** Si se omite, la tarjeta es de solo lectura. */
  edicion?: {
    tipo: TipoVinculo;
    objeto: "empresa" | "contacto";
    /** Ordena los ids según la tabla del vínculo. */
    par: (otroId: string) => { aId: string; bId: string };
  };
  canEdit: boolean;
}

export function VinculosCard({ titulo, relacion, duenoId, rutaBase, edicion, canEdit }: Props) {
  const { data = [], isLoading, isError, isFetching, refetch } = useRelacionCrm(relacion, duenoId);
  const vinculo = useVinculoCrm();
  const editable = canEdit && !!edicion;
  const [idAQuitar, setIdAQuitar] = useState<string | null>(null);
  const [limite, setLimite] = useState(25);
  const seleccion = data.find((registro) => registro.id === idAQuitar);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-subsection">{titulo}{!isLoading && !isError && ` (${data.length})`}</CardTitle>
        {editable && (
          <BuscadorObjetoCrm
            objeto={edicion.objeto}
            excluir={data.map((d) => d.id)}
            disabled={vinculo.isPending}
            onElegir={(id) => vinculo.mutate({ tipo: edicion.tipo, ...edicion.par(id) })}
          />
        )}
      </CardHeader>
      <CardContent>
        {isLoading && <p className="text-body-sm text-muted-foreground">Cargando…</p>}
        {isError && (
          <ErrorStateInline
            title="No pudimos consultar los vínculos"
            message={data.length ? "Mostramos los últimos vínculos consultados." : "Reintenta para consultar los registros ligados."}
            onRetry={() => void refetch()}
            retrying={isFetching}
          />
        )}
        {!isLoading && !isError && data.length === 0 && (
          <p className="text-body-sm text-muted-foreground">Sin registros ligados.</p>
        )}
        <ul className="divide-y">
          {data.slice(0, limite).map((r) => (
            <li key={r.id} className="flex min-h-11 items-center justify-between gap-2 py-2">
              {r.empresaEliminada && (relacion === "empresas-de-contacto" || relacion === "empresas-de-oportunidad") ? (
                <div className="min-w-0 truncate text-body-sm">
                  <span>{r.nombre}</span>
                  <span className="ml-2 text-muted-foreground">Empresa eliminada</span>
                </div>
              ) : (
                <Link to={`${rutaBase}/${r.id}`} className="min-w-0 truncate text-body-sm text-primary hover:underline">
                  {r.nombre}
                </Link>
              )}
              {editable && (
                <Button
                  size="icon" variant="ghost" className="h-11 w-11 sm:h-7 sm:w-7"
                  aria-label={`Quitar vínculo con ${r.nombre}`}
                  disabled={vinculo.isPending}
                  onClick={() => setIdAQuitar(r.id)}
                >
                  <X className="size-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
        {limite < data.length && <Button variant="outline" onClick={() => setLimite(limite + 25)}>Mostrar más vínculos</Button>}
        <ConfirmActionDialog
          open={editable && !!seleccion}
          onOpenChange={(open) => { if (!open && !vinculo.isPending) setIdAQuitar(null); }}
          title={`¿Quitar el vínculo con ${seleccion?.nombre ?? ""}?`}
          description="Se quitará el vínculo de esta ficha. El registro vinculado se conserva."
          confirmLabel="Quitar vínculo"
          cancelLabel="Conservar vínculo"
          variant="destructive"
          isPending={vinculo.isPending}
          onConfirm={() => {
            if (!editable || !seleccion || vinculo.isPending) return;
            vinculo.mutate({ tipo: edicion.tipo, ...edicion.par(seleccion.id), quitar: true }, {
              onSuccess: () => setIdAQuitar(null),
            });
          }}
        />
      </CardContent>
    </Card>
  );
}
