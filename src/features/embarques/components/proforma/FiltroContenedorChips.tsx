/**
 * Chips de filtro por contenedor para el paso de selección de conceptos
 * de la proforma. Solo se muestra si el embarque tiene ≥ 2 contenedores.
 *
 * v12.6.0
 */
import { cn } from "@/lib/utils";
import type { FiltroContenedor } from "@/features/embarques/domain/conceptosPorContenedor";
import type { EmbarqueContenedor } from "@/features/embarques/types/contenedor";

interface Props {
  contenedores: EmbarqueContenedor[];
  value: FiltroContenedor;
  onChange: (v: FiltroContenedor) => void;
}

export function FiltroContenedorChips({ contenedores, value, onChange }: Props) {
  if (contenedores.length < 2) return null;

  const opciones: Array<{ id: FiltroContenedor; label: string }> = [
    { id: 'todos', label: 'Todos' },
    { id: 'generales', label: 'Generales' },
    ...contenedores.map((c) => ({
      id: c.id,
      label: c.numero_contenedor || `Contenedor ${c.orden}`,
    })),
  ];

  return (
    <div className="flex flex-wrap gap-1.5 pb-1">
      <span className="text-body-sm text-muted-foreground self-center mr-1">Filtrar por contenedor:</span>
      {opciones.map((op) => {
        const active = value === op.id;
        return (
          <button
            key={op.id}
            type="button"
            aria-pressed={active}
            className={cn(
              "inline-flex min-h-11 items-center rounded-full border px-2.5 py-0.5 text-body-sm font-semibold transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:min-h-0",
              active
                ? "border-transparent bg-primary text-primary-foreground hover:bg-primary/80"
                : "border-input text-foreground hover:bg-muted",
            )}
            onClick={() => onChange(op.id)}
          >
            {op.label}
          </button>
        );
      })}
    </div>
  );
}
