import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { ExpedienteResumenCard } from "@/features/expediente/components/ExpedienteResumenCard";
import { calcularExpedienteCliente } from "@/features/cliente/domain/documentosCliente";
import { calcularExpediente } from "@/features/proveedor/domain/documentosProveedor";
import AltaProspectoDialog from "@/features/portal-broker/components/AltaProspectoDialog";
import { prepararImportacion } from "@/features/costeo/tarifario/importarTarifas";
import { detectarConflictos, seleccionInicial } from "@/features/costeo/tarifario/duplicadosTarifas";
import { insertTarifaConRecargos } from "@/features/costeo/services/tarifas/mutations";
import { fetchAgenteTarifas, type AgenteTarifaRow } from "@/features/portal-agente/services/tarifas";
import { AgenteTarifaCard } from "@/features/portal-agente/routes/_sections/AgenteTarifaCard";
import { TipoCambioCotizacionCard } from "@/features/cotizacion/components/wizard/TipoCambioCotizacionCard";
import { requiereTipoCambioCotizacion } from "@/features/cotizacion/domain/mezclaMonedas";
import { crearEmbarqueBorradorDesdeCotizacion } from "@/features/cotizacion/services/conversiones/embarques";
import { tcEmbarque } from "@/features/cotizacion/services/tcEmbarque";

const doc = {
  archivo: "local.pdf", mime_type: "application/pdf", nombre: "CSF",
  tamano_bytes: 257, tipo: "Constancia de situación fiscal", notas: null,
  fecha_documento: "2026-01-01", fecha_vencimiento: "2026-02-01", created_at: "2026-01-01T17:00:00Z",
} as const;
export function Expedientes() {
  const [credito, cambiarCredito] = useState(false);
  const [nacional, cambiarNacional] = useState(true);
  const [renovado, renovar] = useState(false);
  const cliente = { ...doc, id: "csf-a", cliente_id: "cliente-a" };
  const docs = renovado ? [cliente, { ...cliente, id: "csf-b", fecha_documento: "2026-05-01", fecha_vencimiento: "2027-01-01" }] : [cliente];
  return <>
    <label><input type="checkbox" onChange={e => cambiarCredito(e.target.checked)} />Crédito</label>
    <ExpedienteResumenCard titulo="Cliente" resumen={calcularExpedienteCliente(docs, credito, "2026-05-01")}
      onAgregar={tipo => { if (tipo === doc.tipo) renovar(true); }} />
    <label><input type="checkbox" onChange={e => cambiarNacional(!e.target.checked)} />Extranjero</label>
    <ExpedienteResumenCard titulo="Proveedor" resumen={calcularExpediente([
      { ...doc, id: "banco", tipo: "Comprobante de datos bancarios", proveedor_id: "p1", fecha_vencimiento: null },
    ], nacional, "2026-05-01")} />
  </>;
}

export function Broker() {
  const [open, setOpen] = useState(false);
  return <>
    <button onClick={() => setOpen(true)}>Alta de empresa</button>
    <AltaProspectoDialog brokerId="broker-a" nombreInicial="" open={open} onClose={() => setOpen(false)} />
  </>;
}

const catalog = {
  puertos: [{ id: "o", name: "Shanghai", code: "CNSHA" }, { id: "d", name: "Manzanillo", code: "MXZLO" }],
  agentes: [{ id: "ag", nombre: "Agente" }],
  navieras: [{ id: "n", name: "Naviera" }],
  tipos: [{ id: "20", code: "20GP" }],
  rutas: [{ id: "r", puerto_origen_id: "o", puerto_destino_id: "d" }],
};
export function Tarifas() {
  const [monto, setMonto] = useState("");
  const [visible, setVisible] = useState<AgenteTarifaRow>();
  const fila = { Origen: "CNSHA", Destino: "MXZLO", Agente: "Agente", Naviera: "Naviera",
    "Tarifa 20": monto, Inicio: "01/10/2026", Fin: "31/12/2026", Días: 14 };
  const { tarifas } = prepararImportacion([fila, fila], catalog);
  const conflictos = detectarConflictos(tarifas, [], catalog.rutas, "2026-10-01");
  const seleccion = seleccionInicial(tarifas.length, conflictos);
  async function guardar() {
    for (const i of seleccion) await insertTarifaConRecargos("org-a", tarifas[i].input);
    setVisible((await fetchAgenteTarifas())[0]);
  }
  return <>
    <label>Flete<input value={monto} onChange={e => setMonto(e.target.value)} /></label>
    <button disabled={!seleccion.size} onClick={guardar}>Importar {seleccion.size} de {tarifas.length}</button>
    {visible && <AgenteTarifaCard t={visible} onDuplicar={() => setMonto("")} onEditar={t => setMonto(String(t.flete_base))} />}
  </>;
}

export function Cotizar() {
  const navegar = useNavigate();
  const [tc, setTc] = useState<number | null>(null);
  const mixta = requiereTipoCambioCotizacion([{ total: 500 }], [], null, "USD", [{ moneda: "MXN", costo_total: 75 }]);
  async function crear() {
    if (mixta) await tcEmbarque("cot-a", tc);
    navegar("/embarques/" + await crearEmbarqueBorradorDesdeCotizacion("cot-a"));
  }
  return <>
    {mixta && <TipoCambioCotizacionCard value={tc} onChange={setTc} />}
    <button disabled={mixta && tc == null} onClick={crear}>Crear embarque</button>
    <Link to="/dev/pdf-preview/cotizacion/cot-a">Previsualizar PDF</Link>
  </>;
}
