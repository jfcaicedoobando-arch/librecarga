import { useEffect, useState } from "react";
import { sinFechaFiscal } from "./FuenteFiscal";
import { History } from "lucide-react";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDate, formatNumber } from "@/lib/formatters";
import { consultarHistorialRep, type RegistroRep } from "../../services/historialRep";
import { DocumentoRep } from "./DescargasRep";

interface Props { id: string; uuid: string; cerrar: () => void }

function Datos({ registro, uuid, id }: { registro: RegistroRep; uuid: string; id: string }) {
  const f = registro.fiscal;
  const decimal = (n: number) => formatNumber(n, { minimumFractionDigits: 2, maximumFractionDigits: 6 });
  return <div className="lc-finance lc-comparison space-y-3 text-body-sm">
    <p role="status" className="text-section">{registro.acuseVerificado ? "Sustitución completada · Acuse verificado" : "Acuse por verificar"}</p>
    <dl className="space-y-3">
      <DocumentoRep pagoId={id} uuid={registro.original} tipo="original" titulo="UUID original cancelado" />
      <DocumentoRep pagoId={id} uuid={uuid} tipo="sustituto" titulo="UUID vigente" />
    </dl>
    <p>Sustitución completada el {formatDate(registro.cerrado)}</p>
    <p className="text-muted-foreground">{sinFechaFiscal}. La fecha de cierre corresponde al trámite.</p>
    {registro.acuseVerificado && <p>Acuse de cancelación verificado en el historial.</p>}
    {f ? <div className="lc-section space-y-1 tabular-nums">
      <p className="font-medium">REP vigente · Pago del {formatDate(f.fecha)}</p>
      <p>Tipo de cambio fiscal · {decimal(f.tipoCambio)} MXN por USD</p>
      <p>IVA trasladado · {decimal(f.iva)} USD · {formatCurrency(f.ivaMxn, "MXN")}</p>
      <p>Total del pago · {formatCurrency(f.totalMxn, "MXN")}</p>
      <p className="text-muted-foreground">La valuación fiscal se conserva por separado del registro de Tesorería.</p>
    </div> : <p>Esta sustitución no tiene desglose fiscal guardado. Consulta el XML del REP vigente.</p>}
    {!registro.acuseVerificado && <p role="alert">Falta verificar el acuse. Solicita su revisión a Contabilidad.</p>}
  </div>;
}

export function HistorialRep({ id, uuid, cerrar }: Props) {
  const [registro, setRegistro] = useState<RegistroRep | null>();
  const [descargando, setDescargando] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let activo = true;
    void consultarHistorialRep(id, uuid).then(
      dato => { if (activo) setRegistro(dato); },
      () => { if (activo) setError("No se pudo verificar el historial. Actualiza el pago e inténtalo de nuevo."); },
    );
    return () => { activo = false; };
  }, [id, uuid]);

  async function descargar() {
    if (!registro?.acuseVerificado || descargando) return;
    setDescargando(true);
    setError("");
    try { await consultarHistorialRep(id, uuid, registro.original); }
    catch { setError("No se pudo verificar el acuse. Actualiza el historial del cobro."); }
    finally { setDescargando(false); }
  }

  return <FormDialogShell open icon={History} title="Historial del REP" size="md"
    description="Última sustitución finalizada que corresponde al comprobante vigente."
    onOpenChange={open => { if (!open) cerrar(); }} busy={descargando}
    footer={<>
      <Button type="button" variant="outline" disabled={descargando} onClick={cerrar}>Cerrar</Button>
      {registro?.acuseVerificado && <Button type="button" disabled={descargando} onClick={() => void descargar()}>
        {descargando ? "Verificando…" : "Descargar acuse XML"}
      </Button>}
    </>}>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {!error && registro === undefined && <p role="status">Consultando el historial…</p>}
    {registro === null && <p role="status">Este REP no tiene sustituciones finalizadas en LibreCarga.</p>}
    {registro && <Datos registro={registro} uuid={uuid} id={id} />}
  </FormDialogShell>;
}
