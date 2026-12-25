import { PageHeader } from "@/components/shared/PageHeader";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { AlertCircle, Banknote, Hand, Receipt } from "lucide-react";
import { formatCurrencyCompact } from "@/lib/formatters";

interface Props {
  saludo: string;
  nombre: string;
  hoyStr: string;
  vencidoMxn: number;
  porPagarMxn: number;
  porTimbrar: number;
}

interface Chip {
  icon: React.ReactNode;
  label: string;
  variant: NonNullable<BadgeProps["variant"]>;
}

/**
 * v13.96.0 (auditoría mobile): en lugar de una sola píldora con los 3 valores
 * concatenados con "·" — que en mobile se rompía a 2 líneas dentro del Badge
 * y quedaba ilegible — ahora renderizamos un chip por métrica con icono y
 * color semántico. Cada chip es ancho-contenido (`w-fit`) y wrappea de manera
 * natural en el flex container del PageHeader.
 *
 * El emoji de saludo se envuelve en `<span role="img">` para asegurar
 * fallback de fuente; antes podía renderizar como cuadro vacío en algunos
 * dispositivos sin la fuente Apple Color Emoji.
 */
export function FinanceHeader({
  saludo,
  nombre,
  hoyStr,
  vencidoMxn,
  porPagarMxn,
  porTimbrar,
}: Props) {
  const rawChips: (Chip | null)[] = [
    vencidoMxn > 0
      ? {
          icon: <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
          label: `${formatCurrencyCompact(vencidoMxn, "MXN")} vencido`,
          variant: "destructive",
        }
      : null,
    porPagarMxn > 0
      ? {
          icon: <Banknote className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
          label: `${formatCurrencyCompact(porPagarMxn, "MXN")} por pagar`,
          variant: "warning",
        }
      : null,
    porTimbrar > 0
      ? {
          icon: <Receipt className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
          label: `${porTimbrar} por timbrar`,
          variant: "info",
        }
      : null,
  ];
  const chips: Chip[] = rawChips.filter((c): c is Chip => c !== null);

  const titulo = (
    <span className="inline-flex items-center gap-2">
      {saludo}
      {nombre ? `, ${nombre}` : ""}
      <Hand className="h-6 w-6 text-warning" aria-hidden="true" />
    </span>
  );


  return (
    <PageHeader
      title={titulo}
      description={hoyStr}
      actions={
        chips.length > 0 ? (
          <div className="flex flex-wrap gap-1.5 w-full md:w-auto">
            {chips.map((c) => (
              <Badge
                key={c.label}
                variant={c.variant}
                className="gap-1 px-2.5 py-1 tabular-nums"
              >
                {c.icon}
                {c.label}
              </Badge>
            ))}
          </div>
        ) : undefined
      }
    />
  );
}
