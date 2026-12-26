import { useId } from "react";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import type { useCotejoTextoPdf } from "../hooks/useCotejoTextoPdf";

type Props = { resultado: ReturnType<typeof useCotejoTextoPdf>; alCambiar: () => void };

export function CotejoTextoPdf({ resultado, alCambiar }: Props) {
  const checkId = useId();
  const { evidencia, cotejo, revisado, revisar } = resultado;
  if (!evidencia) return <p role="status">Comparando la lectura con el texto del PDF original…</p>;
  if (evidencia === "no-verificado") return (
    <p role="alert" className="text-body-sm text-destructive">No se pudo verificar el original de esta versión. Actualiza la lista y vuelve a abrir la revisión.</p>
  );
  if (typeof evidencia !== "object" || !cotejo || (!cotejo.comparados && !evidencia.movimientos.length &&
      !cotejo.diferencias.length && !evidencia.sinMovimientos.length)) {
    return <p>Sin texto comparable. Revisa el original página por página antes de confirmar.</p>;
  }
  const { comparados, coincidencias, diferencias, pendientes } = cotejo;
  return (
    <section aria-label="Cotejo con el texto del original" className="space-y-2 rounded-md border p-3">
      <SectionHeading as="h3" variant="subsection">Cotejo con el texto del original</SectionHeading>
      <p>Campos comparados · {comparados}. Movimientos que coinciden · {coincidencias} de {evidencia.movimientos.length} reconocidos en el PDF.</p>
      {!!evidencia.sinTexto.length && <p>Sin texto utilizable en las páginas {evidencia.sinTexto.slice(0, 20).join(", ")}{evidencia.sinTexto.length > 20 && "…"}. Revísalas en el original.</p>}
      {!!evidencia.ambiguos && <p>Hay campos con valores distintos en el PDF. Verifícalos directamente.</p>}
      {!!pendientes && <p>Filas de la lectura sin coincidencia exacta · {pendientes}. Revisa también los cargos repetidos.</p>}
      {!!evidencia.sinMovimientos.length && <p>El original incluye el texto «Sin movimientos». Confirma el periodo y los saldos.</p>}
      {diferencias.length > 0 && (
        <>
          <p role="alert" className="text-body-sm text-destructive">Diferencias por revisar · {diferencias.length}. Corrige la lectura o coteja cada diferencia con el original.</p>
          <ul className="max-h-40 list-disc space-y-1 overflow-auto overscroll-contain break-words pl-4" tabIndex={0} aria-label="Diferencias con el PDF">
            {diferencias.map((aviso, i) => <li key={i}>{aviso}</li>)}
          </ul>
          <div className="flex items-start gap-2">
            <Checkbox id={checkId} checked={revisado} onCheckedChange={(v) => { revisar(v === true); alCambiar(); }} />
            <Label htmlFor={checkId} className="font-normal leading-snug">
              Revisé cada diferencia en el PDF original y confirmo que la captura es correcta.
            </Label>
          </div>
        </>
      )}
      <p>El cotejo compara los campos reconocidos y la página, fecha, referencia e importe con signo de cada movimiento.
        Verifica en el PDF las descripciones, el orden y cualquier dato que falte.</p>
    </section>
  );
}
