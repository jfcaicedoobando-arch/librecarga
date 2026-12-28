import { type Ref, useId, useState } from "react";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export function NotaRevision({ detalle, anotar, ref }: {
  detalle: string; anotar: (s: string) => void; ref?: Ref<HTMLTextAreaElement>;
}) {
  const detId = useId();
  const [ampliada, ampliar] = useState(false);
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <Label htmlFor={detId}>Justificación, orden o referencia del soporte</Label>
        <Button type="button" size="sm" variant="ghost" aria-expanded={ampliada} aria-controls={detId}
          onClick={() => ampliar(!ampliada)}>{ampliada ? "Reducir nota" : "Ampliar nota"}</Button>
      </div>
      <Textarea ref={ref} rows={ampliada ? 15 : 3} id={detId} value={detalle} onChange={(e) => anotar(e.target.value)} />
    </div>
  );
}
