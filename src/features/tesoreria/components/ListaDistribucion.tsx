import { diferente, identificadores, sinReferencia } from "../domain/identificarApunte";
import { abonoProtegido, estadoAuxiliar } from "../domain/conciliacionPago";
import { useState } from "react";
import { Link, useInRouterContext } from "react-router";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";
import type { PagoLibro } from "../domain/libroPagos";
import SearchInput from "@/components/shared/SearchInput";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDate } from "@/lib/formatters";
import { coincideBusquedaBancaria, importeInvalido } from "../domain/busquedaBancaria";
import { centavos, libre, type Apunte } from "../domain/evidencia";
import { formatoImporteRevision } from "../domain/import/importesRevision";

type Filtros = { texto: string; fecha: boolean; elegidos: boolean; saldo: number | null };
const todos: Filtros = { texto: "", fecha: false, elegidos: false, saldo: null };
type Props = {
  opciones: Apunte[];
  exactas: number;
  fecha: string;
  moneda: string;
  saldo: number;
  montos: Record<string, string>;
  aplicar: (id: string, valor: string) => void;
  referencia?: string;
  documentos?: Map<string, PagoLibro[]>;
};

function filtrar({ opciones, montos, fecha, documentos }: Props, filtros: Filtros) {
  return opciones.filter(m =>
    (!filtros.fecha || m.fecha === fecha) &&
    (!filtros.elegidos || Number(montos[m.id]) > 0) &&
    (filtros.saldo === null || libre(m) === filtros.saldo) &&
    coincideBusquedaBancaria(filtros.texto, libre(m) / 100, m.concepto, m.referencia, m.id, formatDate(m.fecha),
      ...(documentos?.get(m.id) ?? []).map(p => [p.documento_folio, p.contraparte, p.folio_rep].join(" "))),
  );
}

function FiltrosDistribucion({ filtros, cambiar, saldo, moneda }: {
  filtros: Filtros; cambiar: (filtros: Filtros) => void; saldo: number; moneda: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <SearchInput className="w-full min-w-0 grow sm:w-64" value={filtros.texto}
        placeholder="Proveedor, folio o importe" aria-label="Buscar en el auxiliar por proveedor, folio o importe"
        onChange={texto => cambiar({ ...filtros, texto, saldo: null })} />
      <Button type="button" size="sm" variant={filtros.fecha ? "default" : "outline"}
        aria-pressed={filtros.fecha} onClick={() => cambiar({ ...filtros, fecha: !filtros.fecha })}>
        Misma fecha
      </Button>
      <Button type="button" size="sm" variant={filtros.elegidos ? "default" : "outline"}
        aria-pressed={filtros.elegidos} onClick={() => cambiar({ ...filtros, elegidos: !filtros.elegidos })}>
        Sólo elegidos
      </Button>
      <Button type="button" size="sm" variant="outline" disabled={saldo <= 0}
        onClick={() => cambiar({ ...todos, saldo, texto: formatoImporteRevision(saldo / 100, moneda).slice(moneda.length + 1) })}>
        Buscar por saldo
      </Button>
    </div>
  );
}

function EnlaceCobro({ pago, texto }: { pago: PagoLibro; texto: string }) {
  const { role } = usePermissions();
  const compra = pago.tipo === "pago";
  const url = (compra ? "/compras/facturas/" : "/facturacion/") + pago.documento_id;
  const embarque = compra && pago.embarque_id ? "/embarques/" + pago.embarque_id : null;
  return <>
    {pago.documento_id && hasRouteAccess(role, url)
      ? <Link className="text-primary underline" to={compra ? url : url + "?tab=cobros#cobro-" + pago.id}>{texto}</Link>
      : texto}
    {embarque && hasRouteAccess(role, embarque) && <> · <Link className="text-primary underline"
      aria-label={"Ver embarque de " + (pago.documento_folio || "factura de proveedor")} to={embarque}>Ver embarque</Link></>}
  </>;
}

function DocumentosApunte({ pagos, moneda }: { pagos?: PagoLibro[]; moneda: string }) {
  const navegable = useInRouterContext();
  return <>{pagos?.map(p => {
    const rep = p.tipo === "cobro" ? "REP " + (p.folio_rep || p.estado_rep || "por verificar") : null;
    const texto = [p.contraparte, p.documento_folio, rep, formatoImporteRevision(p.monto, moneda)].filter(Boolean).join(" · ");
    return <p key={p.id} className="break-words">{navegable ? <EnlaceCobro pago={p} texto={texto} /> : texto}</p>;
  })}</>;
}

function AvisoReferencias({ cantidad }: { cantidad: number }) {
  if (!cantidad) return null;
  return <p className="text-body-sm">
    {cantidad === 1 ? "Una referencia distinta." : cantidad + " referencias distintas."} Comprueba beneficiario y folios con la orden antes de aplicar.
  </p>;
}

function EtiquetaApunte({ m, moneda, id }: { m: Apunte; moneda: string; id?: string }) {
  return (
    <Label id={`apunte-${m.id}`} htmlFor={`dist-${m.id}`} className="block font-normal [overflow-wrap:anywhere]">
      <span className="font-medium">{m.concepto || m.referencia}</span>
      {abonoProtegido(m) && <span className="block">{estadoAuxiliar(m)}</span>}
      {id && <span className="block tabular-nums">{id}</span>}
      <span className="block tabular-nums text-muted-foreground">
        {formatDate(m.fecha)} · Disponible {formatoImporteRevision(libre(m) / 100, moneda)}
        {m.concepto && m.referencia.trim() && <> · Ref. <span className="font-mono">{m.referencia}</span></>}
      </span>
    </Label>
  );
}

function FilaDistribucion({ m, moneda, fecha, saldo, montos, aplicar, repetido, referencia, documentos }: Pick<Props,
  "moneda" | "fecha" | "saldo" | "montos" | "aplicar" | "referencia" | "documentos"> & { m: Apunte; repetido?: string }) {
  const valor = montos[m.id] ?? "";
  const actual = Number(valor) > 0 ? centavos(+valor) : 0;
  const disponible = Math.max(0, Math.min(libre(m), saldo + actual));
  const importe = formatoImporteRevision(disponible / 100, moneda);
  const descripcion = [m.concepto, formatDate(m.fecha), m.referencia, repetido].filter(Boolean).join(" · ");
  const invalido = importeInvalido(m, valor);
  const salida = m.importe < 0;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b py-2">
      <div className="w-full min-w-0 grow space-y-1 sm:w-52">
        <EtiquetaApunte m={m} moneda={moneda} id={repetido} />
        {!m.referencia.trim() && <p>{sinReferencia(m)}</p>}
        <DocumentosApunte pagos={documentos?.get(m.id)} moneda={moneda} />
        {!salida && diferente(m, fecha, referencia) &&
          <p>Referencia distinta. Comprueba el ordenante.</p>}
        <div className="flex flex-wrap gap-1">
          {salida && diferente(m, fecha, referencia) && <Badge variant="outline" size="sm">Ref. distinta</Badge>}
          {repetido && <Badge variant="warning" size="sm">Importe repetido</Badge>}
          {m.fecha !== fecha && <Badge variant="outline" size="sm">Otra fecha</Badge>}
          {actual > 0 && <Badge variant="info" size="sm">Ya elegido</Badge>}
        </div>
      </div>
      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
        <Input id={`dist-${m.id}`} className="w-32 min-w-28 flex-1 text-right tabular-nums sm:flex-none"
          type="number" min={0} max={libre(m) / 100} step="0.01" value={valor} aria-invalid={invalido}
          onChange={e => aplicar(m.id, e.target.value)} />
        <Button type="button" size="sm" variant="outline" aria-describedby={`apunte-${m.id}`}
          aria-label={repetido ? `Aplicar ${importe} · ${descripcion}` : undefined}
          disabled={!disponible || actual === disponible}
          onClick={() => aplicar(m.id, String(disponible / 100))}>
          Aplicar {importe}
        </Button>
        {valor && <Button type="button" size="sm" variant="ghost" aria-label={`Quitar ${descripcion}`}
          onClick={() => aplicar(m.id, "")}>Quitar</Button>}
      </div>
      {invalido && <p className="w-full text-destructive">Usa hasta dos decimales sin exceder el disponible.</p>}
    </div>
  );
}

export function ListaDistribucion(props: Props) {
  const { opciones, montos, exactas, fecha, moneda, saldo, aplicar } = props;
  const [filtros, cambiar] = useState(todos);
  const [verOtros, mostrarOtros] = useState(false);
  const filtrando = !!(filtros.texto || filtros.fecha || filtros.elegidos);
  // Primero el importe exacto. Si no coincide, conservar a la vista todo el día.
  // La búsqueda explícita y «Sólo elegidos» también incluyen otras fechas.
  const delDia = opciones.filter(m => m.fecha === fecha);
  const iniciales = exactas ? opciones.slice(0, exactas) : delDia;
  const restantes = opciones.length - iniciales.length;
  const mostrarMas = !filtrando && restantes > 0;
  const visibles = mostrarMas && !verOtros ? iniciales : filtrar(props, filtros);
  const ids = new Set(visibles.map(m => m.id));
  const ocultos = opciones.filter(m => !!montos[m.id] && !ids.has(m.id)).length;
  const distintas = visibles.filter(m => m.importe < 0 && diferente(m, fecha, props.referencia)).length;
  const repetidos = identificadores(opciones);
  return (
    <>
      <FiltrosDistribucion filtros={filtros} cambiar={cambiar} saldo={saldo} moneda={moneda} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span role="status">
          {visibles.length} de {opciones.length} apuntes
          {ocultos > 0 && ` · Con importe fuera del filtro: ${ocultos}`}
        </span>
        {filtrando && <Button type="button" size="sm" variant="ghost" onClick={() => cambiar(todos)}>Quitar filtros</Button>}
      </div>
      {filtros.saldo !== null && (
        <p>Coincidencia por importe disponible. Comprueba el folio y la fecha con el soporte antes de aplicar.</p>
      )}
      <AvisoReferencias cantidad={distintas} />
      {mostrarMas && (
        <Button type="button" size="sm" variant="outline" aria-expanded={verOtros} onClick={() => mostrarOtros(!verOtros)}>
          {verOtros ? "Ocultar otros apuntes" : exactas ? `Otros apuntes para distribuir (${restantes})` : `Ver otras fechas (${restantes})`}
        </Button>
      )}
      {!visibles.length && <p>{mostrarMas ? "Sin apuntes disponibles este día." : "Sin coincidencias. Prueba con otro folio o quita los filtros."}</p>}
      <div className="lc-ledger">
        {visibles.map(m => (
          <FilaDistribucion key={m.id} m={m} moneda={moneda} fecha={fecha} saldo={saldo} montos={montos}
            aplicar={aplicar} repetido={repetidos.get(m.id)}
            documentos={props.documentos} referencia={props.referencia} />
        ))}
      </div>
    </>
  );
}
