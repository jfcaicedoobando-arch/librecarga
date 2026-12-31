import { ApuntesExcluidos, type AbrirRevision } from "./ApuntesExcluidos";
import { AccesoCobro } from "./ag19/AccesoCobro";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { formatDate } from "@/lib/formatters";
import { formatoImporteRevision } from "../domain/import/importesRevision";
import { centavos, elegible, fechaHistorica, libre, resto, type AccionBanco, type Apunte, type Bandeja, type Linea } from "../domain/evidencia";
import { coincidenciasAbono } from "../domain/identificarApunte";
import { useRepartoCobros, type ParametrosReparto } from "../hooks/useRepartoCobros";
import { useCobrosDelDia } from "../hooks/useCobrosDelDia";
import { GruposCobros, SaldosDistribucion } from "./GruposCobros";
import { AyudaApunte } from "./AyudaApunte";
import { ListaDistribucion } from "./ListaDistribucion";
import { LoteContraDeposito } from "./LoteContraDeposito";

function etiqueta(total: number, saldo: number, cantidad: number, importe: number, moneda: string) {
  if (!total) return "Confirmar distribución";
  if (saldo < 0) return "El importe excede el saldo disponible";
  const monto = formatoImporteRevision(total / 100, moneda);
  if (saldo === 0 && cantidad === 1) return `Vincular ${importe < 0 ? "cargo" : "abono"} por ${monto}`;
  return `Confirmar distribución ${saldo ? "parcial" : "completa"} de ${monto}`;
}

function Resumen({ linea, total, saldo, cantidad, moneda }: {
  linea: Linea; total: number; saldo: number; cantidad: number; moneda: string;
}) {
  const importe = centavos(linea.importe);
  const vinculado = importe - resto(linea);
  const porcentaje = Math.min(100, Math.floor((total + vinculado) * 1000 / importe) / 10);
  const monto = (valor: number) => formatoImporteRevision(valor / 100, moneda);
  return (
    <div className="sticky top-0 z-10 space-y-2 border-y bg-background py-2 tabular-nums">
      <p className="font-medium [overflow-wrap:anywhere]">
        {formatDate(linea.fecha)}{linea.referencia && <span className="font-mono"> · Ref. {linea.referencia}</span>}
        {" · "}{linea.importe < 0 ? "Cargo" : "Abono"} {monto(importe)}
      </p>
      <div role="status" aria-atomic="true" className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {vinculado > 0 && <span>Ya vinculado {monto(vinculado)}</span>}
        <span>{cantidad} {cantidad === 1 ? "elegido" : "elegidos"} · {monto(total)}</span>
        <strong className={saldo < 0 ? "text-destructive" : "text-foreground"}>
          {saldo < 0 ? "Exceso" : "Por aplicar"} {monto(Math.abs(saldo))}
        </strong>
        <span className="text-muted-foreground">{porcentaje}% distribuido</span>
      </div>
      <Progress className="h-1.5" aria-label="Porcentaje distribuido con la selección" value={porcentaje} />
    </div>
  );
}

interface Props extends ParametrosReparto {
  revisarCobro?: AbrirRevision;
  avisoId?: string;
  expediente?: (partidas: { movimiento: string; importe: number }[], extracto?: string, soloExtracto?: boolean) => ReactNode;
  captura?: ReactNode;
  enviar: (tipo: AccionBanco, datos: object) => void;
  irANota: () => void;
}

function Avisos({ faltaNota, invalida, aclaracion, irANota }: {
  faltaNota: boolean; invalida: boolean; aclaracion: boolean; irANota: () => void;
}) {
  return (
    <>
      {invalida && <p role="alert">Revisa los importes capturados, incluidos los que quedan fuera del filtro.</p>}
      {aclaracion && <p role="status">En aclaración. No puedes confirmar mientras falte el soporte.</p>}
      {faltaNota && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="status">Escribe la justificación del soporte para confirmar.</p>
          <Button type="button" size="sm" variant="outline" onClick={irANota}>Ir a la justificación</Button>
        </div>
      )}
    </>
  );
}

function AvisoLote({ datos, linea }: { datos: Bandeja; linea: Linea }) {
  if (linea.importe < 0 || !datos.fechasLotePendiente?.includes(linea.fecha)) return null;
  return <p role="status" className="rounded-md bg-muted p-2">Hay un lote de esta fecha por revisar. Su abono y los posibles reemplazos quedan fuera de la selección. Abre el lote desde el auxiliar antes de registrar otro cobro.</p>;
}

function distribuible(datos: Bandeja, l: Linea) {
  return resto(l) > 0 && !l.revision?.historica && !fechaHistorica(datos, l.fecha);
}

export function DistribuirEvidencia(props: Props) {
  const { cuenta, datos, linea } = props;
  if (!distribuible(datos, linea)) return null;
  return cuenta && (!datos.cierre || datos.cierre < linea.fecha)
    ? <ConLibro {...props} cuenta={cuenta} /> : <Reparto {...props} />;
}

function ConLibro(props: Props & { cuenta: string }) {
  const libro = useCobrosDelDia(props.cuenta, props.linea.fecha, props.linea.importe < 0 ? "pago" : "remesa");
  return <Reparto {...props} libro={libro} />;
}

function enReparto(total: number, invalida: boolean, { grupos, incompleta }: ReturnType<typeof useRepartoCobros>["opcionesGrupo"]) {
  return Boolean(total || invalida || grupos.length || incompleta);
}

function puedeCapturar({ linea, datos }: Props, ocupado: boolean, exactas: number, excluido: boolean) {
  return !ocupado && !exactas && !excluido && !coincidenciasAbono(linea, datos.movimientos).length;
}

type Opciones = Props & { libro?: ReturnType<typeof useCobrosDelDia> };

function Entradas({ props, excluidos, ocupado }: {
  props: Opciones; excluidos: Apunte[]; ocupado: boolean;
}) {
  const { linea, datos, revisarCobro, libro } = props;
  const unica = coincidenciasAbono(linea, datos.movimientos).length === 1;
  const bloqueado = ocupado || libro?.isFetching || libro?.isError;
  return <>
    <ApuntesExcluidos apuntes={excluidos} linea={linea} moneda={datos.moneda}
      abrir={!bloqueado && unica ? revisarCobro : undefined} />
    {revisarCobro && !bloqueado && <AccesoCobro abrir={revisarCobro} linea={linea} movimientos={datos.movimientos} />}
  </>;
}

function Reparto(props: Opciones) {
  const { linea: l, datos, enviar, detalle, captura, expediente, libro, irANota, aclaracion } = props;
  // Los filtros sólo cambian la vista. El reparto y los bloqueos usan la lista completa.
  const { opciones, montos, sugerencia, opcionesGrupo, cambio, partidas, total, saldo, disponible,
    faltaSoporte, invalida, invalido, sinConfirmar, sugerir, manual, limpiar, confirmar, documentos,
    requiereAviso, soloExtracto, incompleto, mixto, extracto } = useRepartoCobros(props);
  const coincide = (m: (typeof opciones)[number]) => m.fecha === l.fecha && libre(m) === resto(l);
  const primeras = opciones.filter(coincide);
  const excluidos = datos.movimientos.filter(m => !elegible(m) && m.fecha === l.fecha && Math.sign(m.importe) === Math.sign(l.importe));
  const ocupado = enReparto(total, invalida, opcionesGrupo);
  const puedeCrear = puedeCapturar(props, ocupado, primeras.length, excluidos.some(coincide));
  return (
    <section className="lc-section space-y-3" aria-label="Vincular con el auxiliar">
      <SectionHeading as="h3" variant="subsection">Vincular con el auxiliar</SectionHeading>
      <p className="font-medium [overflow-wrap:anywhere]">{l.concepto}</p>
      <Resumen linea={l} total={total} saldo={saldo} cantidad={partidas.length} moneda={datos.moneda} />
      <AvisoLote datos={datos} linea={l} />
      <Entradas props={props} excluidos={excluidos} ocupado={ocupado} />
      {mixto ? <p role="alert">El aviso de remesa solo admite cobros. Separa los apuntes de otro tipo.</p> : expediente?.(partidas, extracto, soloExtracto)}
      {faltaSoporte && !mixto && <p role="status">Completa el expediente para vincular el grupo.</p>}
      <AyudaApunte cargo={l.importe < 0} fecha={l.fecha} captura={puedeCrear ? captura : null} />
      <LoteContraDeposito linea={l} documentos={documentos} opciones={opciones}
        movimientos={datos.movimientos} moneda={datos.moneda} />
      <p className="tabular-nums">Pendiente actual del PDF {formatoImporteRevision(resto(l) / 100, datos.moneda)}</p>
      <p>Revisa la referencia y la contraparte antes de elegir uno o varios apuntes.</p>
      {libro?.isError && <p role="status">No se pudo consultar el libro de pagos. Revisa los apuntes manualmente.</p>}
      <GruposCobros {...opcionesGrupo} moneda={datos.moneda} seleccion={sugerencia} elegir={sugerir} />
      {cambio && <p role="alert">Cambió el grupo. Revisa los cobros y vuelve a seleccionarlos.</p>}
      {incompleto && <p role="alert">Un apunte dejó de estar disponible. Limpia el reparto y vuelve a revisar las partidas.</p>}
      {Object.values(montos).some(Boolean) && (
        <Button type="button" size="sm" variant="ghost" onClick={limpiar}>Limpiar reparto</Button>
      )}
      {primeras.length > 0 && <p className="font-medium">Misma fecha e importe disponible · {primeras.length}</p>}
      {opciones.length ? (
        <div data-reparto="" className="space-y-3"><ListaDistribucion opciones={[...primeras, ...opciones.filter(m => !coincide(m))]} exactas={primeras.length}
          fecha={l.fecha} saldo={saldo} moneda={datos.moneda} montos={montos}
          aplicar={manual} referencia={l.referencia} documentos={documentos} /></div>
      ) : (
        <p>Sin apuntes disponibles. Comprueba la cuenta y la fecha o registra una aclaración.</p>
      )}
      <SaldosDistribucion saldo={saldo} disponible={disponible} moneda={datos.moneda} />
      <Avisos invalida={invalido} aclaracion={aclaracion} faltaNota={total > 0 && !detalle.trim()} irANota={irANota} />
      <Button type="button" className="h-auto min-h-11 max-w-full whitespace-normal"
        disabled={invalida || sinConfirmar}
        onClick={() => void confirmar(() => enviar("confirmar", {
          modo: "remesa", partidas, ...(requiereAviso && { expediente: true, avisoId: props.avisoId }),
          ...(requiereAviso && props.soporteConRep && { extracto }),
        }))}
      >
        {etiqueta(total, saldo, partidas.length, l.importe, datos.moneda)}
      </Button>
    </section>
  );
}
