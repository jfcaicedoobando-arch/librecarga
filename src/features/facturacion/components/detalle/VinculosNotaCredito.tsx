import { Link2 } from "lucide-react";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { formatCurrency } from "@/lib/formatters";
import { useVinculosNotaCredito } from "../../hooks/useVinculosNotaCredito";
import type { VistaVinculosNC } from "../../services/vinculosNotaCredito";

const impedimentos: Record<string, string> = {
  documento_invalido: "Verifica la vigencia y los UUID de la factura y de la nota.",
  periodo_cerrado: "La factura o la nota pertenece a un periodo contable cerrado.",
  moneda_distinta: "La factura y la nota están en monedas distintas.",
  sin_conceptos: "La nota carece de conceptos para comparar.",
  sin_coincidencia: "Algún renglón no coincide con un concepto de la factura.",
  ambiguo: "Hay varias coincidencias posibles para un mismo renglón.",
  excede_concepto: "Los descuentos acumulados superan la base del concepto.",
  vinculo_invalido: "Hay un vínculo previo que no coincide con la factura.",
  importe_invalido: "No se pudieron comprobar los importes de los conceptos.",
  embarque_inactivo: "El embarque del concepto no está activo.",
};

function Desglose({ vista }: { vista: VistaVinculosNC }) {
  const { estado, bloqueos, renglones, moneda, acuse } = vista;
  return <>
    {estado === "bloqueada" && <div role="alert">
      <p className="font-medium">No se pueden confirmar los vínculos.</p>
      {bloqueos.map(b => <p key={b}>{impedimentos[b] ?? "Revisa la documentación de origen."}</p>)}
    </div>}
    {estado === "vinculada" && <div role="status" className="space-y-1">
      <p className="font-medium">Los conceptos ya están vinculados.</p>
      {acuse && <p className="text-body-sm wrap-anywhere">Acuse · {acuse}</p>}
    </div>}
    <ol className="space-y-2">
      {renglones.map(r => <li key={r.renglon} className="rounded-md border p-3 text-body-sm space-y-1 wrap-anywhere">
        <p className="font-medium">Renglón {r.renglon} · {r.expediente ?? "Sin embarque identificado"}
          {r.clave && " · SAT " + r.clave}{r.vinculado && " · Vinculado"}</p>
        <p>Nota · {r.descripcion} · <strong>{formatCurrency(Number(r.base), moneda)}</strong></p>
        {r.concepto && r.baseFactura && <p>Factura · {r.descripcionFactura} · {formatCurrency(Number(r.baseFactura), moneda)}</p>}
      </li>)}
    </ol>
  </>;
}

interface Props { factura: string; nota: string; organizacion: string; cerrar: () => void }

export function VinculosNotaCredito({ factura, nota, organizacion, cerrar }: Props) {
  const v = useVinculosNotaCredito(factura, nota, organizacion);
  const vista = v.vigente ? v.vista : undefined;
  const disponible = vista?.estado === "disponible";
  const fallo = v.vigente ? v.fallo : "Cambió la sesión o la organización. Vuelve a abrir la factura.";
  const ocupado = v.guardando;
  return <FormDialogShell open icon={Link2} size="lg" busy={ocupado}
    onOpenChange={open => { if (!open && !ocupado) cerrar(); }}
    title={vista ? `Vínculos de ${vista.folioNota} con ${vista.folio}` : "Revisar vínculos de conceptos"}
    description="Los importes se muestran sin IVA. Vincular los conceptos asigna el descuento al embarque. El CFDI, el cobro y el saldo se conservan."
    footer={<>
      <Button type="button" variant="outline" disabled={ocupado} onClick={cerrar}>Cerrar</Button>
      {v.vigente && fallo && <Button type="button" onClick={v.actualizar}>Consultar estado</Button>}
      {disponible && <Button type="button" loading={ocupado} disabled={ocupado || !v.listo}
        onClick={() => void v.confirmar()}>Confirmar vínculos</Button>}
    </>}>
    <div className="space-y-3">
      {v.vigente && v.aviso && <p role="status">{v.aviso}</p>}
      {fallo && <p role="alert">{fallo}</p>}
      {!vista && !fallo && <p role="status">Consultando conceptos de la nota y la factura…</p>}
      {vista && <Desglose vista={vista} />}
      {disponible && <>
        <label className="block space-y-1 text-body-sm">
          <span>Motivo y documentos revisados (20 a 400 caracteres)</span>
          <Textarea disabled={ocupado} required minLength={20} maxLength={400}
            value={v.motivo} onChange={e => v.escribir(e.target.value)} />
        </label>
        <label className="flex items-start gap-3 text-body-sm">
          <Checkbox disabled={ocupado} checked={v.revisado} onCheckedChange={valor => v.aceptar(valor === true)} />
          Cotejé ambos documentos y verifiqué los conceptos, los importes y los embarques.
        </label>
      </>}
    </div>
  </FormDialogShell>;
}
