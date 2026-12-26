import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import type { avanceDemoras } from "../../domain/demorasBandeja";

type Avance = ReturnType<typeof avanceDemoras>;

export function DemorasAvance({ avance }: { avance: Avance }) {
  const tiles = [
    { label: "Pendientes", valor: avance.pendiente, cls: "text-warning" },
    { label: "Autorizadas", valor: avance.autorizada, cls: "text-success" },
    { label: "Rechazadas", valor: avance.rechazada, cls: "text-destructive" },
  ];
  return <Card data-testid="demoras-avance">
    <CardContent className="space-y-3 p-4">
      <div className="grid grid-cols-3 gap-3">
        {tiles.map((t) => <div key={t.label}>
          <p className="text-label text-muted-foreground">{t.label}</p>
          <p className={`text-kpi tabular-nums ${t.cls}`}>{t.valor}</p>
        </div>)}
      </div>
      <div className="space-y-1">
        <div className="flex justify-between text-label text-muted-foreground">
          <span>Avance de revisión</span><span className="tabular-nums">{avance.porcentaje}% de {avance.total}</span>
        </div>
        <Progress value={avance.porcentaje} aria-label="Avance de revisión de demoras" />
      </div>
    </CardContent>
  </Card>;
}
