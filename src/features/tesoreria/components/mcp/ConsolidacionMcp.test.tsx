import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { queryKeys } from "@/lib/query";
import { decidirPropuesta, leerPropuesta } from "../../services/mcp";
import { SolicitudesMcp } from "./SolicitudesMcp";

const entorno = vi.hoisted(() => ({ rpc: vi.fn(), role: "admin", id: "" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: entorno.rpc } }));
vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: persona } }) }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ role: entorno.role }) }));
vi.mock("@/hooks/shared/useOrgActiva", () => ({ useOrgActiva: () => ({ organizationId: org }) }));
vi.mock("@/hooks/shared/useFiltroUrl", () => ({ useTextoUrl: () => [entorno.id, vi.fn()] }));

const uuid = (n: number) => "00000000-1111-4111-8111-" + String(n).padStart(12, "0");
const [org, persona, cuenta, id] = [uuid(1), uuid(2), uuid(3), uuid(4)];
const fecha = "2026-06-10";
const motivo = "Cotejé ambos registros con el comprobante original.";
const resumen = {
  accion: "consolidacion_embarques", empresa: "Empresa de prueba", cuenta, banco: "Banco", ultimos: "0203",
  fecha, linea: uuid(5), referencia: "", importe: 6515, moneda: "USD", naturaleza: "Consolidación por duplicidad",
  soporte: "Orden original", motivo: "Mismo embarque", documento: "FP-001", tercero: "Proveedor de prueba",
  apto: true, bloqueos: [],
  forma: null, metodo: null, tipoCambio: 18, saldo: 1500, saldoFinal: 8015, cartera: null, carteraFinal: null,
  origen: uuid(6), destino: uuid(7), facturaOrigen: uuid(8), facturaDestino: uuid(9),
  pagoOrigen: uuid(10), pagoDestino: uuid(11), movimiento: uuid(12), movimientoDuplicado: uuid(13),
  costoOrigen: uuid(14), costoDestino: uuid(15), houseOrigen: uuid(16), houseDestino: uuid(17), houseReemplazo: true,
  expedienteOrigen: "IMP001", expedienteDestino: "IMP002", folioOrigen: "FP-001", folioDestino: "FP-002",
  fechaDuplicado: "2026-08-07", house: "H222", master: "M111", contenedor: "CTR987",
  folioProveedor: "INV123", revision: "a".repeat(64), importeCostoOrigen: 6350, tipoCambioOrigen: 18,
  tipoCambioDestino: 18.5, diferenciaCostoMxn: 3257.5, cotizacionOrigen: uuid(18),
  costosRetirar: [{ id: uuid(19), concepto: "Maniobras", importe: 510, moneda: "MXN" }],
  ventasRetirar: [{ id: uuid(20), concepto: "Gestión sin facturar", importe: 150, moneda: "USD" }],
  ventasDestino: [{ folio: "F123", importe: 7600, moneda: "USD" }],
};
const propuesta = () => ({
  id, resumen, version: "version-usada", autor: persona, creada: fecha,
  vence: new Date(Date.now() + 600_000).toISOString(), acuse: null,
  puente: { estado: "paused", pausa: true, entrega: null, poliza: null },
});
const acuse = {
  solicitud: id, version: "version-usada", fecha, estado: "registrada", motivo, autor: persona, responsable: persona,
  accion: resumen.accion, origen: resumen.origen, destino: resumen.destino, expedienteOrigen: "IMP001", expedienteDestino: "IMP002",
  factura: resumen.facturaOrigen, pago: resumen.pagoOrigen, movimiento: resumen.movimiento, importe: 6515, moneda: "USD",
  facturaCancelada: resumen.facturaDestino, pagoRevertido: resumen.pagoDestino, movimientoRevertido: resumen.movimientoDuplicado,
  costo: resumen.costoDestino, house: resumen.houseOrigen, houseAnterior: resumen.houseDestino, cotizacionOrigen: resumen.cotizacionOrigen,
};

function abrir(filtro = cuenta) {
  const client = new QueryClient();
  render(<MemoryRouter initialEntries={["/tesoreria/conciliacion"]}>
    <QueryClientProvider client={client}><SolicitudesMcp cuenta={filtro} /></QueryClientProvider>
  </MemoryRouter>);
  return client;
}

beforeEach(() => {
  entorno.role = "admin";
  entorno.id = id;
  entorno.rpc.mockReset().mockResolvedValue({ data: propuesta() });
});

it("enlaza la propuesta de empresa a su cuenta sin tomar ninguna decisión", async () => {
  entorno.id = "bandeja";
  entorno.rpc.mockResolvedValue({ data: { solicitudes: [{
    id, accion: resumen.accion, cuenta, alias: "Banco USD", fecha, estado: "pendiente", creada: fecha,
  }] } });
  abrir("");
  expect(await screen.findByRole("link", { name: /Consolidación de embarques/ }))
    .toHaveAttribute("href", "/tesoreria/conciliacion?cuenta=" + cuenta + "&mcp=" + id);
  expect(entorno.rpc).toHaveBeenCalledOnce();
});

it.each(["admin", "admin_org"])("exige revisión y destino, valida el acuse y actualiza reportes con %s", async role => {
  entorno.role = role;
  entorno.rpc.mockResolvedValueOnce({ data: propuesta() }).mockResolvedValue({ data: { ...propuesta(), acuse } });
  const client = abrir();
  const invalida = vi.spyOn(client, "invalidateQueries");
  const aprobar = await screen.findByRole("button", { name: "Aprobar consolidación" });
  expect(aprobar).toBeDisabled();
  expect(screen.getByRole("link", { name: "IMP001" })).toHaveAttribute("href", "/embarques/" + resumen.origen);
  expect(screen.getByRole("link", { name: "FP-002" })).toHaveAttribute("href", "/compras/facturas/" + resumen.facturaDestino);
  for (const name of ["Ver cargo bancario", "IMP001", "IMP002", "FP-001", "FP-002"]) {
    const enlace = screen.getByRole("link", { name });
    expect(enlace).toHaveAttribute("target", "_blank");
    expect(enlace).toHaveAttribute("rel", "noopener noreferrer");
  }
  expect(screen.getByText(/Maniobras/)).toHaveTextContent("MXN 510.00");
  expect(screen.getByText(/Gestión sin facturar/)).toHaveTextContent("USD 150.00");
  expect(screen.getByText(/F123/)).toHaveTextContent("USD 7,600.00");
  expect(screen.getByText(/Se libera la cotización/)).toBeVisible();
  expect(screen.getByText(/LibrePaq se mantiene pausada/)).toHaveTextContent("Las actualizaciones pueden quedar en cola.");
  fireEvent.change(screen.getByLabelText("Motivo de tu decisión"), { target: { value: motivo } });
  const destino = screen.getByLabelText(/Escribe IMP002/);
  fireEvent.change(destino, { target: { value: "IMP001" } });
  fireEvent.click(screen.getByRole("checkbox", { name: /USD 6,515.00 de FP-001.*USD 6,515.00 de FP-002/ }));
  expect(aprobar).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox", { name: /Revisé personalmente/ }));
  expect(aprobar).toBeDisabled();
  fireEvent.change(destino, { target: { value: "IMP002" } });
  expect(aprobar).toBeEnabled();
  fireEvent.click(aprobar);
  fireEvent.click(aprobar);
  await screen.findByText("Consolidación registrada en LibreCarga");
  expect(screen.queryByRole("button", { name: "Aprobar consolidación" })).toBeNull();
  expect(entorno.rpc).toHaveBeenCalledTimes(2);
  const { origen, destino: destinoId, pagoOrigen, pagoDestino, facturaOrigen, facturaDestino, revision } = resumen;
  expect(entorno.rpc).toHaveBeenLastCalledWith("mcp_erp", { p_org: org, p_accion: "aprobar", p_datos: {
    cuenta, id, motivo, version: "version-usada", revisionConfirmada: true,
    consolidacionConfirmada: { origen, destino: destinoId, pagoOrigen, pagoDestino, facturaOrigen, facturaDestino, revision },
  } });
  for (const queryKey of [queryKeys.embarques.all, queryKeys.reportes.all, queryKeys.operaciones.stats(org), queryKeys.profit.all,
    queryKeys.embarques.single(origen), queryKeys.embarques.single(destinoId), queryKeys.embarques.documentos(destinoId)])
    expect(invalida).toHaveBeenCalledWith({ queryKey }, { throwOnError: true });
});

it.each(["contador", "super_admin", "tesorero"])("no ofrece una decisión a %s", async role => {
  entorno.role = role;
  abrir();
  await screen.findByText(/Solo un administrador/);
  expect(screen.queryByRole("button", { name: "Aprobar consolidación" })).toBeNull();
  expect(entorno.rpc).toHaveBeenCalledOnce();
});

it("bloquea referencias ambiguas y permite devolver sin declarar una aprobación", async () => {
  entorno.rpc.mockResolvedValueOnce({ data: { ...propuesta(), resumen: { ...resumen, pagoDestino: resumen.pagoOrigen } } })
    .mockResolvedValueOnce({ data: { ...propuesta(), acuse: { ...acuse, estado: "devuelta" } } });
  abrir();
  await screen.findByText(/deben poder distinguirse/);
  expect(screen.getByRole("button", { name: "Aprobar consolidación" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Motivo de tu decisión"), { target: { value: "Aclarar" } });
  fireEvent.click(screen.getByRole("button", { name: "Devolver" }));
  await screen.findByText("Consolidación devuelta en LibreCarga");
  expect(entorno.rpc).toHaveBeenLastCalledWith("mcp_erp", { p_org: org, p_accion: "devolver",
    p_datos: { cuenta, id, motivo: "Aclarar", version: "version-usada" } });
});

it("bloquea una propuesta vencida", async () => {
  entorno.rpc.mockResolvedValue({ data: { ...propuesta(), vence: "2001-01-01T00:00:00Z" } });
  abrir();
  await screen.findByText(/La propuesta venció/);
  expect(screen.queryByRole("button", { name: "Aprobar consolidación" })).toBeNull();
});

it("permite rechazar con motivo aunque el flete o el expediente por retirar coincidan con el destino", async () => {
  const caso = { ...propuesta(), resumen: { ...resumen, origen: resumen.destino, ventasDestino: [],
    costosRetirar: [{ ...resumen.costosRetirar[0], id: resumen.costoDestino }] } };
  entorno.rpc.mockResolvedValueOnce({ data: caso })
    .mockResolvedValueOnce({ data: { ...caso, acuse: { ...acuse, estado: "rechazada" } } });
  abrir();
  await screen.findByText(/Se necesitan dos expedientes distintos/);
  expect(screen.getByText(/El flete que se conserva aparece/)).toBeVisible();
  expect(screen.getByText(/Faltan las ventas/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Aprobar consolidación" })).toBeDisabled();
  const rechazar = screen.getByRole("button", { name: "Rechazar" });
  expect(rechazar).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Motivo de tu decisión"), { target: { value: "Destino equivocado" } });
  fireEvent.click(rechazar);
  await screen.findByText("Consolidación rechazada en LibreCarga");
  expect(entorno.rpc).toHaveBeenLastCalledWith("mcp_erp", { p_org: org, p_accion: "rechazar",
    p_datos: { cuenta, id, motivo: "Destino equivocado", version: "version-usada" } });
});

it("distingue un destino sin House previo y sin otros rubros por retirar", async () => {
  entorno.rpc.mockResolvedValue({ data: { ...propuesta(), resumen: {
    ...resumen, houseDestino: null, houseReemplazo: false, cotizacionOrigen: null, ventasRetirar: [], costosRetirar: [],
  } } });
  abrir();
  expect(await screen.findByText("Sin costos adicionales.")).toBeVisible();
  expect(screen.getByText("Sin ventas por excluir.")).toBeVisible();
  expect(screen.queryByText(/El House BL anterior/)).toBeNull();
  expect(screen.queryByText(/Se libera la cotización/)).toBeNull();
});

it("respeta los bloqueos de la revisión del servidor", async () => {
  entorno.rpc.mockResolvedValue({ data: { ...propuesta(), resumen: {
    ...resumen, apto: false, bloqueos: ["El Master BL cambió."],
  } } });
  abrir();
  await screen.findByText("El Master BL cambió.");
  expect(screen.getByRole("button", { name: "Aprobar consolidación" })).toBeDisabled();
});

it("bloquea la aprobación si LibrePaq ya no está en pausa", async () => {
  const actual = propuesta();
  entorno.rpc.mockResolvedValue({ data: { ...actual, puente: { ...actual.puente, estado: "active", pausa: false } } });
  abrir();
  await screen.findByText(/LibrePaq debe estar en pausa/);
  expect(screen.getByRole("button", { name: "Aprobar consolidación" })).toBeDisabled();
  expect(entorno.rpc).toHaveBeenCalledOnce();
});

it.each([{ pago: resumen.pagoDestino }, { importe: 6350 }, { movimiento: resumen.movimientoDuplicado }, { pagoRevertido: resumen.pagoOrigen }])(
  "no acredita una consolidación con un acuse ajeno %j", async cambio => {
    entorno.rpc.mockResolvedValue({ data: { ...propuesta(), acuse: { ...acuse, ...cambio } } });
    await expect(leerPropuesta({ org, persona, cuenta }, id)).rejects.toThrow(/comprobar el acuse/);
  },
);

it("descarta una respuesta con otra revisión aunque coincida el importe", async () => {
  entorno.rpc.mockResolvedValue({ data: { ...propuesta(), acuse } });
  const { origen, destino, pagoOrigen, pagoDestino, facturaOrigen, facturaDestino } = resumen;
  await expect(decidirPropuesta({ org, persona, cuenta }, {
    id, motivo, version: "version-usada", accion: "aprobar", revisionConfirmada: true,
    consolidacionConfirmada: { origen, destino, pagoOrigen, pagoDestino, facturaOrigen, facturaDestino, revision: "b".repeat(64) },
  })).rejects.toThrow(/comprobar el acuse/);
});
