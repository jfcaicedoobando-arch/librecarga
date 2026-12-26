import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { pluralizar } from "@/lib/format/pluralizar";
import { Pencil } from "lucide-react";
import { OPTS, type Ctx } from "./overrideHelpers";

export default function BannerOverride({ ctx }: { ctx: Ctx }) {
  const { watch, setValue } = ctx;
  const tarifaId = watch("tarifaId");
  const override = watch("tarifaOverride") ?? {};
  const campos = Object.keys(override).filter(k => override[k]);
  if (!tarifaId || campos.length === 0) return null;

  const limpiar = () => setValue("tarifaOverride", {}, OPTS);

  return (
    <Alert variant="warning" className="py-2">
      <Pencil className="size-4" aria-hidden />
      <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
        <span>
          Sobrescribiste {pluralizar(campos.length, "campo")} de la tarifa: <strong>{campos.join(", ")}</strong>
        </span>
        <Button type="button" variant="ghost" size="sm" onClick={limpiar}>Restaurar desde tarifa</Button>
      </AlertDescription>
    </Alert>
  );
}
