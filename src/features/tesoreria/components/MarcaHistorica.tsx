import { useId } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { formatDate } from "@/lib/formatters";

export function MarcaHistorica({ apertura, manual, asignar, bloqueada, traspaso, abono }: {
  apertura?: string | null; manual: boolean; asignar: (valor: boolean) => void; bloqueada: boolean;
  traspaso: boolean; abono: boolean;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <div data-clasificacion="" className="flex items-start gap-2">
        <Checkbox id={id} checked={!!apertura || manual} disabled={!!apertura || bloqueada}
          onCheckedChange={(v) => asignar(v === true)} />
        <Label htmlFor={id} className="font-normal leading-snug">Operación histórica para cotejar en LibrePaq</Label>
      </div>
      {apertura ? (
        <p className="rounded-md bg-muted p-3">
          Incluido en la apertura del {formatDate(apertura)}.{" "}
          {traspaso ? "Documenta el traspaso entre estados." : abono
            ? "Confirma el ordenante y la factura con Contabilidad."
            : "Confirma el beneficiario y el soporte con Contabilidad."}{" "}
          Guarda la evidencia sin registrar otro {abono ? "abono" : "cargo"}.
        </p>
      ) : manual && <p>Guarda la evidencia y coteja el registro con Contabilidad en LibrePaq sin duplicarlo.</p>}
    </div>
  );
}
