import { useState } from "react";
import { TASA_IVA } from "@/lib/financial/financialUtils";
import { ClienteExpandible } from "@/features/operaciones/components/ClienteExpandible";
import { avanzarEstadoEmbarqueRpc } from "@/features/embarques/services/embarqueEstadoRpc";
import { decidirDemora } from "@/features/embarques/services/demorasAutorizacion";
import { diasEstadia, periodosCobro, totalEstadia } from "@/features/almacenaje/domain/calculo";
import { crearProforma } from "@/features/proformas/services/crud";
import { calcularTotalesProforma } from "@/features/proformas/domain/proforma";
import { TotalesFiscalesProforma } from "@/features/proformas/components/TotalesFiscalesProforma";
import { buscarGlobal } from "@/features/search/services/busquedaGlobal";
import { contarNoLeidas, marcarTodasLeidas } from "@/features/notificaciones/services/notificacionesInternas";
import { syncActiveOrganizationScope } from "@/lib/auth/authOperationScope";
import { setAuthSnapshot } from "@/lib/auth/authSnapshot";
import EmbarqueCard from "@/features/portal/components/EmbarqueCard";
import { fetchPortalClientUsers } from "@/features/portal/services/identity";

export function Operacion() {
  const [salida, setSalida] = useState("2026-10-07");
  const [estado, setEstado] = useState("Borrador");
  const [folio, setFolio] = useState("");
  const dias = diasEstadia("2026-10-01", salida);
  const venta = totalEstadia({ dias, periodicidad: "Semanal", cantidadUnidades: 2, tarifa: 100 });
  const totales = calcularTotalesProforma([
    { id: "demora", cantidad: 1, precio_unitario: 500, moneda: "USD", aplica_iva: false },
    { id: "estadia", cantidad: 1, precio_unitario: venta, moneda: "MXN", aplica_iva: true },
  ], TASA_IVA);
  async function confirmar() {
    const result = await avanzarEstadoEmbarqueRpc({ embarqueId: "emb-a", nuevoEstado: "Confirmado",
      tipoEvento: "Otro", descripcionEvento: "Prueba", requestId: "confirmar-1" });
    if (!result.pendiente) setEstado("Confirmado");
  }
  async function autorizar() {
    await decidirDemora({ id: "demora", tipo: "venta", decision: "autorizar", moneda: "USD", monto: 500, revision: "2026-10-01T10:00:00Z" });
    setEstado("Autorizada");
  }
  async function generar() {
    const p = await crearProforma({ organizationId: "org-a", embarqueId: "emb-a", clienteId: "cli-a", clienteNombre: "Ejemplo",
      expediente: "EXP-1", blMaster: null, conceptoIds: ["demora", "estadia"], totales, notas: null, operador: null,
      diasCredito: 30, tasaIva: TASA_IVA });
    setFolio(p.numero);
  }
  return <>
    <button onClick={confirmar}>Confirmar embarque</button>
    {estado !== "Borrador" && <ul><ClienteExpandible cliente={{ nombre: "Ejemplo", cantidad: 1, desgloseEstados: {
      Confirmado: 1, "En Tránsito": 0, Llegada: 0, "En Proceso": 0, Cerrado: 0,
    } }} /></ul>}
    <button disabled={estado !== "Confirmado"} onClick={autorizar}>Autorizar demora</button>
    <label>Salida<input type="date" value={salida} onChange={e => setSalida(e.target.value)} /></label>
    <p>{dias} días · {periodosCobro(dias, "Semanal")} periodos</p>
    <TotalesFiscalesProforma bloques={[
      { moneda: "MXN", subtotal: totales.subtotal_mxn, iva: totales.iva_mxn, total: totales.total_mxn, ret_isr: 0, ret_iva: 0 },
      { moneda: "USD", subtotal: totales.subtotal_usd, iva: totales.iva_usd, total: totales.total_usd, ret_isr: 0, ret_iva: 0 },
    ]} />
    <button disabled={estado !== "Autorizada" || !dias} onClick={generar}>Generar proforma</button>
    <output>{folio}</output>
  </>;
}

export function Avisos() {
  const [org, setOrg] = useState("org-a");
  const [label, setLabel] = useState("");
  const [count, setCount] = useState<number>();
  async function consultar() {
    const [resultado] = await buscarGlobal("EXP");
    setLabel(resultado.label);
    setCount(await contarNoLeidas("admin-qa", org));
  }
  async function leer() {
    await marcarTodasLeidas("admin-qa", org);
    await consultar();
  }
  function cambiar() {
    const usuario = { userId: "admin-qa", organizationId: "org-b" };
    setAuthSnapshot({ ...usuario, email: null, organizationName: null, role: "super_admin", effectiveRole: "super_admin" });
    syncActiveOrganizationScope(usuario);
    setLabel(""); setCount(undefined); setOrg("org-b");
  }
  return <>
    <button onClick={consultar}>Buscar expediente</button>
    <button onClick={leer}>Marcar avisos</button>
    <button onClick={cambiar}>Cambiar organización</button>
    <output>{label} · {count}</output>
  </>;
}

export function Portal() {
  const [nombre, setNombre] = useState("");
  async function consultar() {
    const [cliente] = await fetchPortalClientUsers();
    setNombre(cliente.cliente_nombre ?? "");
  }
  return <>
    <button onClick={consultar}>Mis embarques</button>
    {nombre && <section aria-label={nombre}>
      <EmbarqueCard e={{ id: "emb-a", estado: "Confirmado", expediente: "EXP-1", modo: "Marítimo", tipo: "Importación",
        puerto_origen: "Shanghai", puerto_destino: "Manzanillo", etd: null, eta: null, ciudad_origen: null,
        ciudad_destino: null, aeropuerto_origen: null, aeropuerto_destino: null, naviera: "Naviera", aerolinea: null,
        transportista: null, contenedor: null, tipo_servicio: null, tipo_contenedor: null }} />
    </section>}
  </>;
}
