import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { decidirPropuesta, leerBandeja, leerPropuesta } from "../../services/mcp";
import { SolicitudesMcp } from "./SolicitudesMcp";

const mock = vi.hoisted(() => ({
  rpc: vi.fn(), abrir: vi.fn(), id: "", persona: "11111111-1111-4111-8111-111111111111",
  org: "22222222-2222-4222-8222-222222222222",
}));
vi.mock("@/lib/ui/appFeedback", () => ({ notifyError: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mock.rpc } }));
vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: mock.persona } }) }));
vi.mock("@/hooks/shared/useOrgActiva", () => ({ useOrgActiva: () => ({ organizationId: mock.org }) }));
vi.mock("@/hooks/shared/useFiltroUrl", () => ({ useTextoUrl: () => [mock.id, mock.abrir] }));

const cuenta = "33333333-3333-4333-8333-333333333333";
const id = "44444444-4444-4444-8444-444444444444";
const fecha = "2026-10-12T09:30:00Z";
const propuesta = {
  id, autor: mock.persona, version: "version-ok", creada: fecha, vence: fecha, acuse: null,
  puente: { estado: "active", pausa: true, entrega: null, poliza: null },
  resumen: {
    empresa: "Empresa simulada", accion: "cobro", cuenta, banco: "BBVA", ultimos: "1234", fecha: "2026-10-12",
    linea: id, referencia: "QA-REF", importe: 500, moneda: "MXN", destino: id, documento: "F-100", tercero: "Demo",
    forma: "03", metodo: "PPD", tipoCambio: 1, saldo: 12500, saldoFinal: 13000, cartera: 500, carteraFinal: 0,
    motivo: "Verificar depósito", naturaleza: "Cobro", soporte: "CFDI",
  },
};
const acuse = {
  solicitud: id, fecha, estado: "registrada", motivo: "Revisado", autor: mock.persona,
  responsable: mock.persona, version: "version-ok", pago: id, movimiento: id, vinculo: id,
};

function setup() {
  const client = new QueryClient();
  const app = () => <QueryClientProvider client={client}><SolicitudesMcp cuenta={cuenta} /></QueryClientProvider>;
  const view = render(app());
  return () => view.rerender(app());
}
beforeEach(() => {
  mock.rpc.mockReset();
  mock.org = "22222222-2222-4222-8222-222222222222";
  mock.id = id;
});

it("abrir el enlace permite revisar sin ejecutar y confirmar sólo la versión leída", async () => {
  let approved = false;
  mock.rpc.mockImplementation(async (_rpc, args) => {
    if (args.p_accion === "aprobar") approved = true;
    return { data: { ...propuesta, acuse: approved ? acuse : null } };
  });
  setup();
  await screen.findByText(/Referencia bancaria/);
  expect(mock.rpc).toHaveBeenCalledOnce();
  expect(mock.rpc).toHaveBeenCalledWith("mcp_erp", { p_org: mock.org, p_accion: "detalle", p_datos: { cuenta, id } });
  expect(screen.getByText(/Saldo del auxiliar/)).toHaveTextContent("MXN 12,500.00 → MXN 13,000.00");
  const click = screen.getByRole("button", { name: "Registrar cobro y vincular" });
  expect(click).toBeDisabled();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Revisado" } });
  expect(click).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(click);
  await screen.findByText("Propuesta registrada en LibreCarga");
  expect(screen.getByText(/Envíos en pausa/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Registrar cobro y vincular" })).toBeNull();
  expect(mock.rpc).toHaveBeenCalledWith("mcp_erp", { p_org: mock.org, p_accion: "aprobar",
    p_datos: { cuenta, id, version: "version-ok", motivo: "Revisado" } });
  expect(mock.rpc.mock.calls.filter(([, args]) => args.p_accion === "aprobar")).toHaveLength(1);
});

it("separa la propuesta registrada en Tesorería de la referencia contable durante la pausa", async () => {
  mock.rpc.mockResolvedValue({ data: {
    ...propuesta, acuse, puente: { estado: "paused", pausa: true, entrega: "approved", poliza: "ING-273" },
  } });
  setup();
  expect(await screen.findByText("Propuesta registrada en LibreCarga")).toBeVisible();
  expect(screen.getByText(/Envíos en pausa/)).toHaveTextContent("Póliza del acuse · ING-273");
  expect(mock.rpc.mock.calls.map(([, args]) => args.p_accion)).toEqual(["detalle"]);
});

it("muestra las asignaciones y el remanente de la remesa antes de devolverla", async () => {
  const remesa = {
    ...propuesta,
    resumen: {
      ...propuesta.resumen, accion: "vinculos", modo: "remesa", saldoFinal: propuesta.resumen.saldo,
      statementId: id, versionDocumento: 3, remanenteRemesa: 3000,
      partidas: [{ linea: id, movimiento: cuenta, fecha: "2026-10-12", fechaMovimiento: "2026-10-13",
        importe: 7000, importeBanco: 10000, remanenteBanco: 3000, remanenteAuxiliar: 0 }],
    },
  };
  mock.rpc.mockResolvedValueOnce({ data: remesa }).mockResolvedValue({
    data: { ...remesa, acuse: { ...acuse, estado: "devuelta", pago: null, movimiento: null, vinculo: null } },
  });
  setup();
  expect(await screen.findByText(/Importe pendiente de la remesa/)).toHaveTextContent("MXN 3,000.00");
  expect(screen.getByText(/del renglón/)).toHaveTextContent("MXN 7,000.00");
  expect(mock.rpc.mock.calls.map(([, args]) => args.p_accion)).toEqual(["detalle"]);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Falta revisar el saldo restante" } });
  expect(screen.getByRole("button", { name: "Confirmar vínculos" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Devolver" }));
  expect(await screen.findByText("Propuesta devuelta en LibreCarga")).toBeVisible();
  expect(mock.rpc.mock.calls.map(([, args]) => args.p_accion).filter(a => a !== "detalle")).toEqual(["devolver"]);
});

it("muestra el acuse individual del lote confirmado sin enviar otra confirmación", async () => {
  mock.rpc.mockResolvedValue({ data: {
    ...propuesta,
    resumen: { ...propuesta.resumen, accion: "vinculos" },
    acuse: { ...acuse, pago: null, movimiento: null, vinculo: null,
      vinculos: [{ id, linea: id, movimiento: cuenta, importe: 410 }] },
  } });
  setup();
  expect(await screen.findByText(/Vínculo .*MXN 410.00/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Confirmar vínculos" })).toBeNull();
  expect(mock.rpc.mock.calls.map(([, args]) => args.p_accion)).toEqual(["detalle"]);
});

it("una respuesta perdida se recupera consultando el acuse, sin repetir la escritura", async () => {
  mock.rpc.mockResolvedValueOnce({ data: propuesta }).mockResolvedValueOnce({ error: { message: "detalle interno" } })
    .mockResolvedValue({ data: { ...propuesta, acuse } });
  setup();
  fireEvent.change(await screen.findByRole("textbox"), { target: { value: "Revisado" } });
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Registrar cobro y vincular" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("recuperar el acuse");
  fireEvent.click(screen.getByRole("button", { name: "Actualizar y comprobar acuse" }));
  await screen.findByText("Propuesta registrada en LibreCarga");
  expect(mock.rpc.mock.calls.map(([, args]) => args.p_accion)).toEqual(["detalle", "aprobar", "detalle"]);
});

it("cambiar de empresa elimina la propuesta de pantalla y comprueba el acceso otra vez", async () => {
  mock.rpc.mockResolvedValueOnce({ data: propuesta }).mockResolvedValueOnce({ error: { message: "MCP_ACCESO" } });
  const rerender = setup();
  await screen.findByText(/Referencia bancaria/);
  mock.org = "otra";
  rerender();
  await screen.findByRole("alert");
  expect(screen.queryByText(/Referencia bancaria/)).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
});

it("la bandeja crea acceso de lectura por defecto y nunca coloca el secreto en el DOM", async () => {
  mock.id = "bandeja";
  const token = "lc_mcp_" + "a".repeat(64);
  const data = { solicitudes: [], accesos: [] };
  mock.rpc.mockResolvedValueOnce({ data }).mockResolvedValueOnce({ data: { id, token } }).mockResolvedValue({ data });
  setup();
  fireEvent.click(await screen.findByRole("button", { name: "Crear acceso de consulta" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Copiar clave" })).toBeVisible());
  expect(document.body.innerHTML).not.toContain(token);
  expect(mock.rpc).toHaveBeenCalledWith("mcp_erp", { p_org: mock.org, p_accion: "crear", p_datos: { cuenta, preparar: false } });
});

it("permite rechazar con motivo sin acreditar un pago ni autorizar el cobro", async () => {
  mock.rpc.mockResolvedValueOnce({ data: propuesta }).mockResolvedValue({
    data: { ...propuesta, acuse: { ...acuse, estado: "rechazada", pago: null, movimiento: null, vinculo: null } },
  });
  setup();
  fireEvent.change(await screen.findByRole("textbox"), { target: { value: "Falta soporte" } });
  fireEvent.click(screen.getByRole("button", { name: "Rechazar" }));
  await screen.findByText("Propuesta rechazada en LibreCarga");
  expect(mock.rpc.mock.calls.map(([, args]) => args.p_accion).filter(a => a !== "detalle")).toEqual(["rechazar"]);
  expect(screen.queryByText(/Envíos en pausa/)).toBeNull();
  fireEvent.click(screen.getByText("Volver a mis propuestas"));
  expect(mock.abrir).toHaveBeenLastCalledWith("bandeja");
});

it("crea una clave de preparación, comprueba su copia segura y permite revocarla", async () => {
  mock.id = "bandeja";
  const token = "lc_mcp_" + "b".repeat(64);
  const data = { solicitudes: [{ id, accion: "pago", estado: "pendiente", creada: fecha, fecha }], accesos: [] };
  let activo = false;
  mock.rpc.mockImplementation(async (_rpc, args) => {
    if (args.p_accion === "crear") {
      activo = true;
      return { data: { id, token } };
    }
    if (args.p_accion === "revocar") {
      activo = false;
      return { data: { ok: true } };
    }
    return { data: activo ? { ...data, accesos: [{ id, preparar: true, vence: fecha }] } : data };
  });
  const writeText = vi.fn().mockRejectedValueOnce(new Error("sin permiso")).mockResolvedValue(undefined);
  const previo = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  try {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    setup();
    fireEvent.click(await screen.findByRole("button", { name: /pago · pendiente/ }));
    expect(mock.abrir).toHaveBeenLastCalledWith(id);
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByText("Crear acceso de consulta y preparación"));
    fireEvent.click(await screen.findByText("Copiar clave"));
    await screen.findByText(/No se pudo copiar/);
    fireEvent.click(screen.getByText("Copiar clave"));
    await screen.findByText(/Clave copiada/);
    expect(writeText).toHaveBeenCalledWith(token);
    expect(document.body.innerHTML).not.toContain(token);
    fireEvent.click(screen.getByText("Revocar"));
    await screen.findByText(/Acceso revocado/);
    expect(screen.queryByText("Copiar clave")).toBeNull();
    fireEvent.click(screen.getByText("Actualizar lista"));
    fireEvent.click(screen.getByText("Cerrar"));
    expect(mock.abrir).toHaveBeenLastCalledWith("");
  } finally {
    if (previo) Object.defineProperty(navigator, "clipboard", previo);
    else Reflect.deleteProperty(navigator, "clipboard");
  }
});

it("el enlace sólo abre la bandeja y un fallo al crear acceso no revela la respuesta", async () => {
  mock.id = "";
  const rerender = setup();
  fireEvent.click(screen.getByText("Propuestas y accesos MCP"));
  expect(mock.abrir).toHaveBeenLastCalledWith("bandeja");
  expect(mock.rpc).not.toHaveBeenCalled();
  mock.id = "bandeja";
  mock.rpc.mockResolvedValueOnce({ data: { solicitudes: [], accesos: [] } }).mockResolvedValue({ error: { message: "MCP_MAXIMO" } });
  rerender();
  fireEvent.click(await screen.findByText("Crear acceso de consulta"));
  await screen.findByText(/No se pudo confirmar el cambio/);
  expect(document.body.innerHTML).not.toContain("MCP_MAXIMO");
});

it("comprueba el autor, la cuenta y la versión del acuse y traduce los rechazos", async () => {
  const sesion = { org: mock.org, persona: mock.persona, cuenta };
  mock.rpc.mockResolvedValueOnce({ data: { ...propuesta, autor: id } });
  await expect(leerPropuesta(sesion, id)).rejects.toThrow("esta sesión");
  mock.rpc.mockResolvedValueOnce({ data: { ...propuesta, acuse: { ...acuse, version: "anterior" } } });
  await expect(decidirPropuesta(sesion, { id, version: "actual", motivo: "prueba", accion: "aprobar" })).rejects.toThrow("acuse");
  for (const [message, texto] of [["MCP_VENCIDA", "venció"], ["MCP_PERIODO", "cerrado"], ["MCP_EXISTENTE", "vincularlo"],
    ["MCP_REVISAR", "saldos"], ["LC_CAMBIO", "saldos"], ["MCP_ACCESO", "permiso"]]) {
    mock.rpc.mockResolvedValueOnce({ error: { message } });
    await expect(leerBandeja(sesion)).rejects.toThrow(texto);
  }
});
