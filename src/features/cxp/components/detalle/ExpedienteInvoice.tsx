import { useState } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CardSkeleton } from "@/components/shared/skeletons";
import { useExpedienteInvoice } from "../../hooks/useExpedienteInvoice";

const campos = [
  ["pais", "País del emisor"],
  ["identificacion", "Identificación fiscal"],
  ["beneficiario", "Beneficiario"],
  ["transporte", "BL, guía aérea o referencia de transporte"],
  ["fin_servicio", "Fin efectivo del servicio"],
  ["comprobante", "Evidencia de entrega o servicio"],
  ["remesa", "Orden / SWIFT y comisiones"],
  ["notas", "Notas de débito o crédito y reparto por embarque"],
] as const;

type CampoKey = (typeof campos)[number][0];

function ExpedienteForm({
  data,
  editar,
  guardar,
}: {
  data: ReturnType<typeof useExpedienteInvoice>["consulta"]["data"];
  editar: boolean;
  guardar: ReturnType<typeof useExpedienteInvoice>["guardar"];
}) {
  const [finServicio, setFinServicio] = useState(() => String(data?.fin_servicio ?? ""));
  const [fechaInvalida, setFechaInvalida] = useState(false);

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (fechaInvalida || !finServicio) return;
        const valores = new FormData(e.currentTarget);
        const payload = Object.fromEntries(
          campos.map(([k]): [CampoKey, string] => [k, k === "fin_servicio" ? finServicio : String(valores.get(k) ?? "")]),
        );
        guardar.mutate(payload);
      }}
    >
      <div className="space-y-1">
        <p className="text-body-sm">El despacho dictamina la deducibilidad por separado. Conserva la invoice original en PDF.</p>
        <p className="text-body-sm text-muted-foreground">
          Indica el país con tres letras, por ejemplo CHN o USA. Registra la terminación real del servicio y conserva el soporte de entrega.
        </p>
      </div>
      <fieldset disabled={!editar || guardar.isPending} className="grid gap-3 sm:grid-cols-2">
        {campos.map(([k, label]) => {
          const inputId = `expediente-invoice-${k}`;
          const required = k !== "remesa" && k !== "notas";
          return (
            <div key={k} className="space-y-1.5">
              <Label htmlFor={inputId}>{label}</Label>
              {k === "fin_servicio" ? (
                <DatePickerMx
                  id={inputId}
                  name={k}
                  value={finServicio}
                  onChange={setFinServicio}
                  onInvalidChange={setFechaInvalida}
                  disabled={!editar || guardar.isPending}
                  aria-required={required}
                  className="w-full"
                />
              ) : (
                <Input
                  id={inputId}
                  name={k}
                  maxLength={k === "pais" ? 3 : 2000}
                  pattern={k === "pais" ? "[a-zA-Z]{3}" : undefined}
                  defaultValue={String(data?.[k] ?? "")}
                  required={required}
                  type="text"
                />
              )}
            </div>
          );
        })}
      </fieldset>
      {editar && (
        <div>
          <Button type="submit" disabled={guardar.isPending || fechaInvalida || !finServicio} loading={guardar.isPending}>
            Guardar versión
          </Button>
        </div>
      )}
      {guardar.isError && (
        <Alert variant="destructive">
          <AlertCircle className="size-4" aria-hidden />
          <AlertDescription>
            Revisa permisos, periodo y datos del proveedor. Si otra persona guardó cambios, vuelve a abrir el expediente antes de corregirlo.
          </AlertDescription>
        </Alert>
      )}
      {guardar.isSuccess && (
        <Alert variant="success" role="status">
          <CheckCircle2 className="size-4" aria-hidden />
          <AlertDescription>Versión guardada.</AlertDescription>
        </Alert>
      )}
    </form>
  );
}

export function ExpedienteInvoice({ id, editar, org }: { id: string; editar: boolean; org?: string }) {
  const { consulta, guardar } = useExpedienteInvoice(id, org);
  if (consulta.isError) {
    return (
      <Alert variant="destructive">
        <AlertCircle className="size-4" aria-hidden />
        <AlertDescription>No se pudo consultar el expediente. Comprueba tus permisos.</AlertDescription>
      </Alert>
    );
  }
  if (consulta.isPending) return <CardSkeleton lines={4} showHeader={false} />;
  return <ExpedienteForm key={consulta.data?.id ?? 0} data={consulta.data} editar={editar} guardar={guardar} />;
}
