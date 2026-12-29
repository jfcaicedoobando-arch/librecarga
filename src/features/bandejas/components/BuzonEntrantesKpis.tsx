/**
 * KPIs accionables del buzón CxP. Extraído en v13.366.0 (Power of 10 #1).
 * v13.398.0 — El KPI usado como filtro se marca como activo (anillo) para que
 * se vea por qué la lista está recortada.
 */
import { Clock, FileCode2, Inbox } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DIAS_ATRASO_BUZON, type ChipBuzon } from "@/features/bandejas/domain/facturasEntrantesBuzon";

interface Props {
  total: number;
  atrasados: number;
  sinXml: number;
  /** Chip de filtro activo, para marcar el KPI correspondiente. */
  chipActivo?: ChipBuzon;
  onChip: (chip: ChipBuzon) => void;
}

export function BuzonEntrantesKpis({ total, atrasados, sinXml, chipActivo = "todos", onChip }: Props) {
  const opciones = [
    { id: "todos", label: "Por capturar", value: total, icon: Inbox },
    { id: "atrasados", label: `${DIAS_ATRASO_BUZON}+ días`, value: atrasados, icon: Clock },
    { id: "sin_xml", label: "Sin XML CFDI", value: sinXml, icon: FileCode2 },
  ] as const;

  return (
    <div className="grid grid-cols-3 gap-2">
      {opciones.map(({ id, label, value, icon: Icon }) => (
        <Button key={id} variant="outline" aria-pressed={chipActivo === id} onClick={() => onChip(id)}
          className="h-auto min-w-0 flex-col gap-1 whitespace-normal px-1 py-2 text-label aria-pressed:border-primary aria-pressed:bg-primary/10 sm:flex-row sm:gap-2">
          <Icon className="hidden size-4 sm:block" aria-hidden />
          {label}
          <span className="text-body font-semibold tabular-nums">{value}</span>
        </Button>
      ))}
    </div>
  );
}
