import { useRef, useState } from "react";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

const casos = [
  { id: "F120", fecha: "13 ago", importe: "USD 41,820.00", tipo: "Individual", estado: "Por vincular" },
  { id: "F121 · F122 · F123", fecha: "13 ago", importe: "USD 48,560.00", tipo: "Remesa", estado: "Falta aviso" },
  { id: "Lote 7", fecha: "10 ago", importe: "USD 67,833.00", tipo: "Lote", estado: "Diferencia" },
];

export function Finanzas() {
  const [seleccion, elegir] = useState<number>();
  const [mensaje, informar] = useState("");
  const [filtro, buscar] = useState("");
  const [archivo, adjuntar] = useState("");
  const origen = useRef<HTMLButtonElement | null>(null);
  const detalle = useRef<HTMLElement | null>(null);
  const actual = seleccion === undefined ? null : casos[seleccion];
  const filas = casos.filter(c => c.id.toLowerCase().includes(filtro.toLowerCase()));
  function cambiar(indice?: number, boton?: HTMLButtonElement) {
    if (archivo && !window.confirm("¿Descartar el archivo seleccionado?")) return;
    if (boton) origen.current = boton;
    adjuntar("");
    informar("");
    elegir(indice);
    requestAnimationFrame(() => (boton ? detalle : origen).current?.focus());
  }
  return (
    <PageContainer finance width="wide">
      <PageHeader title="Abonos por revisar" description="Cuenta de prueba · Agosto · USD" />
      <div className="lc-workspace">
        <div className="lc-split" data-lc-active={!!actual}>
          <div data-lc-list="" className="lc-ledger">
            <Label htmlFor="folio">Buscar folio</Label>
            <Input id="folio" value={filtro} onChange={e => buscar(e.target.value)} />
            {filas.length === 0 && <p className="py-4" role="status">Sin resultados para este folio.</p>}
            {filas.map(c => (
              <button key={c.id} type="button" aria-current={actual === c}
                className="flex w-full flex-wrap justify-between gap-2 border-b p-3 text-left hover:bg-muted focus-visible:ring-2"
                onClick={e => cambiar(casos.indexOf(c), e.currentTarget)}>
                <span className="grid gap-1 text-body-sm"><strong>{c.id}</strong>{c.fecha} · {c.tipo}</span>
                <span className="grid gap-1 text-right text-body-sm">
                  <strong>{c.importe}</strong><span className="text-warning">{c.estado}</span>
                </span>
              </button>
            ))}
          </div>
          {actual && (
            <section key={actual.id} data-lc-detail="" tabIndex={-1} ref={detalle} aria-labelledby="operacion">
              <Button variant="ghost" className="lc-back" onClick={() => cambiar()}>Volver a abonos</Button>
              <div className="lc-section">
                <SectionHeading id="operacion">{actual.tipo} · {actual.id}</SectionHeading>
                <dl className="lc-facts mt-4">
                  <div><dt className="text-overline">Banco</dt><dd className="mt-1 font-semibold wrap-anywhere">{actual.importe}</dd></div>
                  <div><dt className="text-overline">Estado</dt><dd className="mt-1 font-semibold wrap-anywhere">{actual.estado}</dd></div>
                </dl>
              </div>
              {seleccion === 1 ? (
                <div className="lc-section lc-editor space-y-3">
                  <SectionHeading as="h3" variant="subsection">Soporte del reparto</SectionHeading>
                  <Label htmlFor="aviso">Aviso del cliente en PDF</Label>
                  <Input type="file" id="aviso" accept="application/pdf" onChange={e => adjuntar(e.target.files?.[0]?.name ?? "")} />
                  <Button disabled={!archivo} onClick={() => informar("Ejemplo revisado. El archivo permanece en tu dispositivo.")}>Revisar aviso</Button>
                </div>
              ) : (
                <div className="lc-section lc-comparison">
                  <SectionHeading as="h3" variant="subsection">{seleccion === 2 ? "Comparar lote" : "Revisión del REP"}</SectionHeading>
                  <dl className="lc-facts my-4">
                    <div><dt className="text-overline">{seleccion === 2 ? "Cuadre interno" : "Tipo de cambio original"}</dt><dd className="mt-1 font-semibold wrap-anywhere">{seleccion === 2 ? "USD 0.00" : "1.0000"}</dd></div>
                    <div><dt className="text-overline">{seleccion === 2 ? "Exceso sobre el depósito" : "Tipo de cambio propuesto"}</dt><dd className="mt-1 font-semibold wrap-anywhere">{seleccion === 2 ? "USD 0.50" : "17.0627"}</dd></div>
                  </dl>
                  <p>{seleccion === 2 ? "Verifica el ajuste ignorado antes de continuar." : "Vincula el abono antes de preparar la sustitución."}</p>
                </div>
              )}
              <p role="status">{mensaje}</p>
            </section>
          )}
        </div>
      </div>
    </PageContainer>
  );
}
