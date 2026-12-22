import { cxp } from "../../queryKeys";
import { useMutation, useQuery } from "@tanstack/react-query";
import { expediente } from "../../services/expedienteInvoice";
import { Button } from "@/components/ui/button";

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
export function ExpedienteInvoice({ id, editar }: { id: string; editar: boolean }) {
  const consulta = useQuery({ queryKey: cxp.invoice(id), queryFn: () => expediente(id), retry: false });
  const guardar = useMutation({
    mutationFn: (values: Record<string, string>) => expediente(id, values),
    onSuccess: async () => {
      await consulta.refetch();
    },
  });
  if (consulta.isError) return <p role="alert">No se pudo consultar el expediente. Comprueba tus permisos.</p>;
  if (consulta.isPending) return <p role="status">Consultando expediente…</p>;
  return (
    <form
      key={consulta.data?.id ?? 0}
      onSubmit={(e) => {
        e.preventDefault();
        const valores = new FormData(e.currentTarget);
        guardar.mutate(Object.fromEntries(campos.map(([k]) => [k, String(valores.get(k) ?? "")])));
      }}
    >
      <p>El despacho dictamina la deducibilidad por separado. Conserva la invoice original en PDF.</p>
      <fieldset disabled={!editar || guardar.isPending} className="grid gap-3 sm:grid-cols-2">
        {campos.map(([k, label]) => (
          <label key={k}>
            {label}
            <input
              className="block w-full rounded border p-2"
              name={k}
              defaultValue={consulta.data?.[k] ?? ""}
              required={k !== "remesa" && k !== "notas"}
              type={k === "fin_servicio" ? "date" : "text"}
            />
          </label>
        ))}
        {editar && <Button type="submit">Guardar versión</Button>}
      </fieldset>
      {guardar.isError && <p role="alert">Revisa permisos, periodo y datos del proveedor.</p>}
      {guardar.isSuccess && <p role="status">Versión guardada.</p>}
    </form>
  );
}
