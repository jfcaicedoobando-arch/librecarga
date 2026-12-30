import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/formatters";
import { invalidarFacturasYPagos } from "../../hooks/invalidarFacturasYPagos";
import { facturas } from "../../queryKeys";
import type { FacturaMigrada } from "../../domain/compararImporteXml";
import {
  aplicarExterna, confirmarExterno, cotejarXml,
  type DocumentoExterno, type ExpedienteExterno, type VistaExterna,
} from "../../services/cfdiExterno";

type Props = {
  migrada?: FacturaMigrada;
  facturaId: string; expediente: ExpedienteExterno; editable: boolean; saldo: number;
};
type Vista = Awaited<ReturnType<typeof cotejarXml>>;
const tipos = { I: "Ingreso", E: "Nota de crédito", P: "Complemento de pago" };

function ResumenXml({ datos }: { datos: VistaExterna["resumen"] }) {
  const pago = datos.aplicacion;
  return <div className="space-y-1 break-words">
    <p className="font-medium">
      {tipos[datos.tipo]} {datos.serie}{datos.folio} · {datos.fecha.slice(0, 10)} · {datos.metodo}{" "}
      {pago ? `Parcialidad ${pago.parcialidad} · ${formatCurrency(pago.importe, pago.moneda)}`
        : formatCurrency(datos.total, datos.moneda)}
      {datos.tc != null && datos.moneda !== "MXN" && ` · TC ${datos.tc}`}
    </p>
    <p>{datos.emisor} → {datos.receptor}</p>
    <p className="break-all font-mono text-body-sm">{datos.uuid}</p>
    {datos.conceptos?.map(c => <p key={c.linea}>
      {c.linea}. {c.descripcion} · {formatCurrency(c.importe, datos.moneda)} · ObjetoImp {c.objeto}
      {c.factor && ` · IVA ${c.factor} ${c.tasa ?? ""}`}
    </p>)}
  </div>;
}

function Autorizacion({ aplicar, ejecutar }: {
  aplicar?: boolean;
  ejecutar: (soporte: string) => void;
}) {
  const [soporte, setSoporte] = useState("");
  const [aprobado, setAprobado] = useState(false);
  return <>
    <label className="block">Motivo y referencia del soporte
      <Input aria-label="Motivo y referencia del soporte" value={soporte} minLength={10} maxLength={500} placeholder="Mínimo 10 caracteres"
        onChange={e => setSoporte(e.target.value)} />
    </label>
    <label className="flex items-start gap-2">
      <input type="checkbox" checked={aprobado} onChange={e => setAprobado(e.target.checked)} />
      {aplicar ? "Autorizo aplicar esta bonificación al saldo de la factura y al concepto elegido."
        : "Verifiqué identidad, vigencia ante el SAT y ausencia de cancelación o sustitución."}
    </label>
    <Button type="button" disabled={!aprobado || soporte.trim().length < 10}
      onClick={() => ejecutar(soporte.trim())}>{aplicar ? "Aplicar NC al saldo" : "Confirmar vínculo"}</Button>
  </>;
}

function Cotejo({ facturaId, migrada, procesar }: Pick<Props, "facturaId" | "migrada"> & { procesar: Procesar }) {
  const [fuente, setFuente] = useState("Bóveda de LibrePaq");
  const [vista, setVista] = useState<Vista>();
  const [completo, setCompleto] = useState(false);
  const [pendientes, setPendientes] = useState(false);
  return <details className="space-y-3">
    <summary className="cursor-pointer font-medium">Cotejar XML original</summary>
    <p>Descarga el XML de la Bóveda en modo de lectura o solicítalo al emisor. Empieza por el ingreso.
      Vincularlo guarda una copia privada sin timbrar, cobrar ni enviar.</p>
    {vista ? <>
      <ResumenXml datos={vista.resumen} />
      <p className="break-all text-body-sm">{vista.fuente} · SHA-256 {vista.huella}</p>
      {vista.actualizar && <p>Se conservará el cotejo anterior.</p>}
      <label className="flex items-start gap-2">
        <input type="checkbox" checked={completo} onChange={e => setCompleto(e.target.checked)} />
        Revisé todas las páginas desde la emisión hasta {vista.hoy} con el SAT o el ERP anterior.
        Cotejé las relaciones, REP y notas de crédito.
      </label>
      {vista.resumen.tipo === "I" && <label className="flex items-start gap-2">
        <input type="checkbox" checked={pendientes} onChange={e => setPendientes(e.target.checked)} />
        Quedan REP o notas de crédito por vincular. Se bloquearán las correcciones hasta completar el cotejo.
      </label>}
      {completo && <Autorizacion ejecutar={motivo => procesar(() => confirmarExterno(facturaId, vista, motivo, pendientes), true)} />}
      <Button type="button" variant="ghost" onClick={() => { setVista(undefined); setCompleto(false); setPendientes(false); }}>Descartar vista</Button>
    </> : <>
      <label className="block">Origen del XML
        <select className="ml-2 rounded border bg-background p-2" value={fuente} onChange={e => setFuente(e.target.value)}>
          <option>Bóveda de LibrePaq</option><option>SAT</option><option>ERP anterior</option>
        </select>
      </label>
      <label className="block">Vista previa privada · XML 4.0 hasta 1 MB
        <Input aria-label="Vista previa privada del XML" type="file" accept=".xml" onChange={e => {
          const archivo = e.target.files?.[0];
          e.target.value = "";
          if (archivo) procesar(async () => setVista(await cotejarXml(facturaId, archivo, fuente, migrada)));
        }} />
      </label>
    </>}
  </details>;
}

type Procesar = (fn: () => Promise<unknown>, guardar?: boolean) => void;

function Aplicacion({ documento, ingreso, facturaId, expediente, saldo, procesar }: Props & {
  documento: DocumentoExterno; ingreso: DocumentoExterno; procesar: Procesar;
}) {
  const [linea, setLinea] = useState(0);
  const { total, moneda } = documento.resumen;
  if (documento.nota) return <p>NC aplicada</p>;
  if (ingreso.pendientes || saldo < total || documento.corte !== expediente.hoy || ingreso.corte !== expediente.hoy) {
    return <p>NC sin aplicar. Revisa el saldo disponible y actualiza ambos cotejos al día de hoy.</p>;
  }
  return <details className="space-y-3">
    <summary className="cursor-pointer font-medium">Aplicar NC ya emitida</summary>
    <p>Saldo actual {formatCurrency(saldo, moneda)} · Después de aplicar {formatCurrency(saldo - total, moneda)}</p>
    <label className="block">Concepto original de la factura
      <select className="block w-full rounded border bg-background p-2" value={linea} onChange={e => setLinea(Number(e.target.value))}>
        <option value={0}>Elegir concepto</option>
        {ingreso.resumen.conceptos?.map(c => <option key={c.linea} value={c.linea}>{c.linea}. {c.descripcion} · ObjetoImp {c.objeto}</option>)}
      </select>
    </label>
    {linea > 0 && <Autorizacion aplicar key={linea}
      ejecutar={motivo => procesar(() => aplicarExterna(facturaId, documento.id, expediente.revision, linea, motivo), true)} />}
  </details>;
}

export function CfdiExterno(props: Props) {
  const { facturaId, expediente: { documentos, propuesta } } = props;
  const ingreso = documentos.find(d => d.resumen.tipo === "I");
  const editable = props.editable && props.expediente.editable;
  const [pendiente, setPendiente] = useState(false);
  const [error, setError] = useState("");
  const qc = useQueryClient();
  const procesar: Procesar = async (fn, guardar) => {
    setPendiente(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cotejar. Revisa el expediente.");
    } finally {
      // También ante respuesta incierta. El XML nunca entra en la caché de consultas.
      if (guardar) {
        invalidarFacturasYPagos(qc, facturaId);
        await Promise.all([facturas.notasCredito(facturaId), facturas.notasCreditoRecientes()]
          .map(queryKey => qc.invalidateQueries({ queryKey })));
      }
      setPendiente(false);
    }
  };
  return <section className="lc-section space-y-3">
    <header>
      <SectionHeading className="[&_h2>span]:whitespace-normal">ERP anterior · {ingreso ? "CFDI externo verificado" : "XML por verificar"}</SectionHeading>
    </header>
    <div className="space-y-3 text-body">
      <p className="text-muted-foreground">La vigencia requiere verificación manual ante el SAT.</p>
      {propuesta && <p>Bonificación propuesta de {formatCurrency(propuesta.diferencia, propuesta.moneda)} · {propuesta.motivo}.
        La propuesta no liquida el saldo.</p>}
      <fieldset disabled={pendiente} className="min-w-0 space-y-3">
        {documentos.map(d => <div key={d.id} className="space-y-2 border-b py-3 last:border-0">
          <ResumenXml datos={d.resumen} />
          <p className="text-muted-foreground">{d.fuente} · Cotejo del {d.desde} al {d.corte}</p>
          {d.pendientes && <p>Faltan comprobantes por vincular. Vuelve a cotejar el ingreso cuando estén completos.</p>}
          {editable && ingreso && d.resumen.tipo === "E" &&
            <Aplicacion {...props} documento={d} ingreso={ingreso} procesar={procesar} />}
        </div>)}
        {editable && <Cotejo facturaId={facturaId} migrada={props.migrada} procesar={procesar} />}
      </fieldset>
      {pendiente && <p role="status">Revisando expediente…</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </div>
  </section>;
}
