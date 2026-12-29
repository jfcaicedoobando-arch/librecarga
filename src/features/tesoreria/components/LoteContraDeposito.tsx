import { centavos, resto, type Apunte, type Linea } from "../domain/evidencia";
import { formatoImporteRevision } from "../domain/import/importesRevision";
import type { PagoLibro } from "../domain/libroPagos";

interface Props {
  linea: Linea;
  opciones: Apunte[];
  documentos: Map<string, PagoLibro[]>;
  movimientos: Apunte[];
  moneda: string;
}

function Diferencias({ m, linea, movimientos, moneda, documentos }: Omit<Props, "opciones"> & { m: Apunte }) {
  const cobros = documentos.get(m.id) ?? [];
  const lote = cobros[0]?.lote_id;
  if (m.tipoRegistro !== "lote_cobro" && !lote) return null;
  const monto = (c: number) => formatoImporteRevision(c / 100, moneda);
  const verificado = lote && m.cobros === cobros.length && cobros.every(p => p.lote_id === lote);
  const vigente = cobros.reduce((suma, p) => suma + centavos(p.monto), 0);
  const diferencia = centavos(m.importe) - vigente;
  const exceso = centavos(m.importe) - centavos(linea.importe);
  const cargos = movimientos.filter(a => a.fecha === linea.fecha && a.importe < 0 && centavos(a.importe) === exceso);
  return (
    <section className="lc-comparison space-y-2 tabular-nums" aria-label="Lote contra depósito seleccionado">
      <p className="font-medium">{m.concepto} · {monto(centavos(m.importe))}</p>
      <dl className="grid grid-cols-[1fr_auto] gap-1">
        <dt>Aplicaciones vigentes</dt><dd className="text-right">{verificado ? monto(vigente) : "Por verificar"}</dd>
        <dt>{verificado && !diferencia ? "Cuadra internamente" : "Diferencia interna"}</dt>
        <dd className="text-right">{verificado ? monto(diferencia) : "Por verificar"}</dd>
        <dt>Depósito original</dt><dd className="text-right">{monto(centavos(linea.importe))}</dd>
        <dt>Disponible del depósito</dt><dd className="text-right">{monto(resto(linea))}</dd>
        <dt className="font-medium">{exceso === 0 ? "Coincide con el depósito" : exceso > 0 ? "El lote excede al banco" : "El lote es menor al depósito"}</dt>
        <dd className="text-right font-medium">{exceso > 0 && "+"}{monto(exceso)}</dd>
      </dl>
      {cargos.map(a => (
        <p key={a.id}>Cargo de {monto(a.importe * 100)} · {a.estadoConciliacion || "Por verificar"}
          {a.motivoIgnorar && " · " + a.motivoIgnorar}. No se compensa automáticamente.</p>
      ))}
    </section>
  );
}

export function LoteContraDeposito({ opciones, ...props }: Props) {
  if (props.linea.importe <= 0) return null;
  return <>{opciones.filter(m => m.fecha === props.linea.fecha).map(m => <Diferencias key={m.id} m={m} {...props} />)}</>;
}
