import { useId, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { DetailTable, DetailTableHead, DetailTableRow } from "@/components/shared/DetailTable";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { useOrgFilter } from "@/hooks/shared/useOrgFilter";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { revisaBanco } from "@/lib/conciliacion2027";
import { invalidarFacturasYPagos } from "@/features/facturacion";
import { centavos, elegible, fechaHistorica, type Apunte, type Bandeja, type Linea } from "../domain/evidencia";
import { formatoImporteRevision as importe } from "../domain/import/importesRevision";
import { useCobrosDelDia } from "../hooks/useCobrosDelDia";
import { corregirLote, validarReparto, type RevisionLote } from "../services/corregirLote";

interface Props { linea: Linea; datos: Bandeja; cuenta: string }

export function CorregirLoteCobro(props: Props) {
  const { linea, datos } = props;
  const r = linea.revision;
  if (linea.importe <= 0 || linea.vinculos.length || r?.aclaracion || r?.historica || r?.contraparte
    || fechaHistorica(datos, linea.fecha) || (datos.cierre && linea.fecha <= datos.cierre)) return null;
  const candidatos = datos.movimientos.filter(m =>
    elegible(m) && !m.aplicado && m.fecha === linea.fecha && centavos(m.importe) > centavos(linea.importe) && m.importe > 0);
  return candidatos.length ? <Lotes {...props} candidatos={candidatos} /> : null;
}

function Lotes({ linea, cuenta, datos, candidatos }: Props & { candidatos: Apunte[] }) {
  const { role } = usePermissions();
  const { organizationId } = useOrgFilter();
  const cobros = useCobrosDelDia(cuenta, linea.fecha);
  const [pago, elegir] = useState("");
  const pagos = cobros.data?.filter(p => p.lote_id && p.moneda === datos.moneda &&
    candidatos.some(m => p.movimiento_id === m.id)) ?? [];
  const seleccionado = pagos.find(p => p.id === pago);
  const mov = candidatos.find(m => m.id === seleccionado?.movimiento_id);
  if (!organizationId || !revisaBanco(role) || !pagos.length || cobros.isError) return null;
  return (
    <details className="lc-section text-body-sm">
      <summary className="cursor-pointer py-2 font-medium">Corregir lote mayor al depósito</summary>
      <p className="my-2">Elige la factura con el desglose del cliente. La diferencia quedará pendiente de cobro.</p>
      <Select value={pago} onValueChange={elegir}>
        <SelectTrigger aria-label="Factura del lote a corregir"><SelectValue placeholder="Elige la factura" /></SelectTrigger>
        <SelectContent>{pagos.map(p => (
          <SelectItem key={p.id} value={p.id}>
            {p.documento_folio} · {p.contraparte} · {importe(p.monto, p.moneda)} · {p.referencia}
          </SelectItem>
        ))}</SelectContent>
      </Select>
      {mov && <Editor key={JSON.stringify([organizationId, role, cuenta, linea.id, linea.versionLinea, mov.version, mov.versionSaldo, pago])}
        linea={linea} datos={datos} cuenta={cuenta} pago={pago} mov={mov} />}
    </details>
  );
}

function Comparar({ vista }: { vista: RevisionLote }) {
  const monto = (n: number) => importe(n, vista.moneda);
  function fila(nombre: string, antes: number, despues: number, id = nombre) {
    return <DetailTableRow key={id}>
      <th scope="row" className="py-1 text-left font-medium">{nombre}</th>
      <td>{monto(antes)}</td><td>{monto(despues)}</td>
    </DetailTableRow>;
  }
  return (
    <div className="lc-comparison space-y-2" role="status">
      <p className="font-medium">Vista previa de la corrección</p>
      <DetailTable caption="Comparación por factura y efecto bancario" className="text-right text-body-sm tabular-nums"
        header={<>
          <DetailTableHead>Concepto</DetailTableHead>
          <DetailTableHead className="text-right">Antes</DetailTableHead>
          <DetailTableHead className="text-right">Después</DetailTableHead>
        </>}>
        {vista.facturas.map(f => fila(f.folio + (f.cotejada ? "" : " · Sin cotejo"), f.antes, f.despues, f.id))}
        {fila("Lote", vista.antes, vista.despues)}
        {fila("Ajuste", -vista.ajuste, 0)}
        {fila("Neto bancario", (centavos(vista.antes) - centavos(vista.ajuste)) / 100, vista.despues)}
        {fila("Saldo de la factura", vista.cartera, (centavos(vista.cartera) + centavos(vista.diferencia)) / 100)}
      </DetailTable>
      {!vista.soporte && <p>Adjunta el desglose del cliente en la distribución con este lote por el total del depósito.</p>}
      {!vista.verificado && <p>Pide a Contabilidad el cotejo de cada CFDI y sus complementos antes de confirmar.</p>}
    </div>
  );
}

type Vista = RevisionLote & { solicitud: string };
type Edicion = Props & { pago: string; mov: Apunte };
function useCorreccion({ linea, cuenta, datos, pago, mov }: Edicion) {
  const id = useId();
  const query = useQueryClient();
  const [ajuste, seleccionar] = useState("");
  const [tratamiento, elegir] = useState("");
  const [motivo, anotar] = useState("");
  const [vista, revisar] = useState<Vista>();
  const [autorizar, permitir] = useState(false);
  const [aviso, informar] = useState("");
  const [ocupado, esperar] = useState(false);
  const diferencia = centavos(mov.importe) - centavos(linea.importe);
  const cargos = datos.movimientos.filter(m => m.ajusteElegible === true && m.estadoConciliacion === "Ignorado" &&
    m.fecha === linea.fecha && !m.aplicado &&
    m.importe < 0 && centavos(m.importe) === diferencia);
  const obsoleto = !!ajuste && !cargos.some(m => m.id === ajuste);
  const autorizado = vista?.verificado && vista.soporte && (!vista.ajuste || autorizar);
  const validacion = vista && validarReparto(vista, cuenta, datos.moneda);
  const confirmar = !!autorizado && !validacion && !obsoleto;
  function limpiar() {
    revisar(undefined);
    permitir(false);
    informar("");
  }
  async function enviar() {
    const sesion = captureAuthOperationScope();
    esperar(true);
    informar("");
    try {
      const r = await corregirLote(linea.id, mov.id, { cuenta, pago, tratamiento, ajuste: ajuste || null, motivo: motivo.trim() },
        confirmar && vista ? { version: vista.version, solicitud: vista.solicitud, autorizarAjuste: autorizar } : undefined);
      if (!sesion.isCurrent()) return;
      if (r.fecha !== linea.fecha || r.moneda !== datos.moneda || r.antes !== mov.importe || r.despues !== linea.importe) {
        throw new Error("El depósito cambió. Actualiza la revisión del mes.");
      }
      revisar({ ...r, solicitud: crypto.randomUUID() });
      if (r.estado === "registrado") {
        invalidarFacturasYPagos(query, r.factura);
      }
    } catch (error) {
      if (sesion.isCurrent()) informar(error instanceof Error ? error.message : "Revisa el historial antes de continuar.");
    } finally {
      if (sesion.isCurrent()) esperar(false);
    }
  }
  return { id, ajuste, seleccionar, tratamiento, elegir, motivo, anotar, vista, autorizar, permitir,
    aviso: aviso || validacion, ocupado, diferencia, cargos, confirmar, limpiar, enviar, obsoleto };
}

function puedeRevisar(tratamiento: string, motivo: string, vista: Vista | undefined, confirmar: boolean) {
  return !!tratamiento && motivo.trim().length >= 10 && (!vista || confirmar);
}

function Editor(props: Edicion) {
  const { datos } = props;
  const { id, ajuste, seleccionar, tratamiento, elegir, motivo, anotar, vista, autorizar, permitir,
    aviso, ocupado, diferencia, cargos, confirmar, limpiar, enviar, obsoleto } = useCorreccion(props);
  if (vista?.estado === "registrado") return <p role="status">Lote corregido y vinculado. El saldo sigue pendiente.</p>;
  return (
    <div className="lc-editor mt-3 space-y-2">
      <p>Reducir el cobro en <strong>{importe(diferencia / 100, datos.moneda)}</strong>.</p>
      <Select value={tratamiento} disabled={ocupado} onValueChange={v => { elegir(v); limpiar(); }}>
        <SelectTrigger aria-label="Tratamiento de la diferencia"><SelectValue placeholder="¿Qué pasará con la diferencia?" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="saldo">Conservar saldo</SelectItem>
          <SelectItem value="nc">Proponer bonificación</SelectItem>
          <SelectItem value="aclaracion">En aclaración</SelectItem>
        </SelectContent>
      </Select>
      {tratamiento === "aclaracion" ? <p>Marca el depósito en aclaración en su clasificación. El lote se conserva.</p> : <>
        {tratamiento === "nc" && <p>Contabilidad revisará la propuesta en la factura. La corrección no emite una nota de crédito.</p>}
        {obsoleto && <p role="alert">El ajuste dejó de estar disponible. Quita la selección y revisa los importes.</p>}
        {!!cargos.length && <Select value={ajuste} disabled={ocupado} onValueChange={v => { seleccionar(v); limpiar(); }}>
          <SelectTrigger aria-label="Cargo de ajuste"><SelectValue placeholder="Identifica el ajuste ignorado" /></SelectTrigger>
          <SelectContent>{cargos.map(c => <SelectItem value={c.id} key={c.id}>
            {importe(c.importe, datos.moneda)} · {c.concepto} · {c.referencia}
          </SelectItem>)}</SelectContent>
        </Select>}
        {ajuste && <Button type="button" variant="ghost" disabled={ocupado} onClick={() => { seleccionar(""); limpiar(); }}>Quitar ajuste</Button>}
        <Label htmlFor={id}>Motivo de la corrección (10 caracteres mínimo)</Label>
        <Textarea id={id} value={motivo} maxLength={500} disabled={ocupado} onChange={e => { anotar(e.target.value); limpiar(); }} />
        {vista && <Comparar vista={vista} />}
        {!!vista?.ajuste && <Label className="flex items-center gap-2">
          <Checkbox checked={autorizar} disabled={ocupado} onCheckedChange={v => permitir(v === true)} />
          Autorizo neutralizar el ajuste identificado. Se conservará en el historial.
        </Label>}
        {aviso && <p role="alert">{aviso}</p>}
        <div className="flex flex-wrap gap-2">
          {vista && <Button variant="outline" type="button" disabled={ocupado} onClick={limpiar}>Revisar de nuevo</Button>}
          <Button type="button" disabled={ocupado || obsoleto || !puedeRevisar(tratamiento, motivo, vista, confirmar)} onClick={enviar}>
            {vista ? "Confirmar corrección y vincular" : "Ver corrección sin guardar"}
          </Button>
        </div>
      </>}
    </div>
  );
}
