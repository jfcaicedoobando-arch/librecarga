/** Buque y viaje (opcionales al guardar; la carta encomienda los exige). */
import { useFormContext } from "react-hook-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { EmbarqueFormValues } from "@/features/embarques/hooks";

export function BuqueViajeFields() {
  const { register } = useFormContext<EmbarqueFormValues>();
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div className="space-y-2">
        <Label htmlFor="emb-buque">Buque</Label>
        <Input id="emb-buque" placeholder="Ej. COSCO OCEANIA" className="uppercase placeholder:normal-case" {...register("buque")} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="emb-viaje">Viaje</Label>
        <Input id="emb-viaje" placeholder="Ej. 116E" className="uppercase placeholder:normal-case" {...register("viaje")} />
      </div>
    </div>
  );
}
