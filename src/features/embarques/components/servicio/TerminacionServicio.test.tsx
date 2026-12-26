import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { terminacionServicio } from "../../services/terminacionServicio";
import { MargenServicio } from "../../index";
import { TerminacionServicio } from "./TerminacionServicio";

const mock = vi.hoisted(() => ({
  rpc: vi.fn(), piloto: true, rol: "coordinador_logistico", persona: "11111111-1111-4111-8111-111111111111",
  org: "22222222-2222-4222-8222-222222222222",
}));
vi.mock("@/lib/ui/appFeedback", () => ({ notifyError: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mock.rpc } }));
vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: mock.persona }, effectiveRole: mock.rol }) }));
vi.mock("@/hooks/shared/useOrgActiva", () => ({ useOrgActiva: () => ({ organizationId: mock.org }) }));
vi.mock("@/hooks/shared/usePilotoBancario", () => ({ usePilotoBancario: () => mock.piloto }));
vi.mock("@/hooks/shared/useDiaNegocio", () => ({ useDiaNegocio: () => "2026-12-31" }));
vi.mock("@/components/ui/date-picker-mx", () => ({
  DatePickerMx: ({ id, value, onChange, onInvalidChange }: {
    id: string; value: string; onChange: (v: string) => void; onInvalidChange?: (inv: boolean) => void;
  }) =>
    <input id={id} value={value} onChange={e => {
      const v = e.target.value;
      onInvalidChange?.(v === "invalida");
      onChange(v === "invalida" ? "" : v);
    }} />,
}));

const id = "33333333-3333-4333-8333-333333333333";
const doc = "44444444-4444-4444-8444-444444444444";
const embarque = { id, organization_id: mock.org, estado: "Entregado" } as const;
const documento = { id: doc, nombre: "Acuse", archivo: "archivo.pdf", estado: "Recibido", updated_at: null } as const;
const version = { id: doc, embarque_id: id, revision: 1, fecha: "2026-10-20", documento: "Acuse", documento_id: doc,
  alcance: "Descarga", motivo: "Acuse de entrega", autor: mock.persona, registrado: "2026-11-04T09:30:00Z" };
const registro = { vigente: true, historial: [version] };
const inicial = { vigente: false, historial: [] };
const fila = { id, expediente: "PRUEBA", fecha: version.fecha, revision: 1, documento: "Acuse", alcance: version.alcance,
  utilidad: 600, costo: 400, venta: 1000, estado: "completo", facturacion: ["2026-11-07"],
  cobros: ["2026-12-03"], banco: ["2026-12-04"], rep: [] };
const reporte = { pendientes: { cantidad: 0, filas: [] }, filas: [fila], utilidad: 600, margen: 60 };

function inicio(parte: "margen" | "captura", sinDocumentos = false) {
  const client = new QueryClient();
  const app = () => <QueryClientProvider client={client}><MemoryRouter>
    {parte === "margen" ? <MargenServicio /> :
      <TerminacionServicio embarque={embarque} documentos={sinDocumentos ? [] : [documento]} canEdit />}
  </MemoryRouter></QueryClientProvider>;
  const view = render(app());
  return () => view.rerender(app());
}

beforeEach(() => {
  mock.rpc.mockReset();
  mock.piloto = true;
  mock.rol = "coordinador_logistico";
});

it("usa el servicio documentado y el motivo para asignar octubre, conserva versión y permite corregir", async () => {
  mock.rpc.mockResolvedValueOnce({ data: inicial }).mockResolvedValue({ data: registro });
  inicio("captura");
  fireEvent.click(await screen.findByRole("button", { name: "Registrar término del servicio" }));
  const guardar = screen.getByRole("button", { name: "Guardar fecha de servicio" });
  expect(guardar).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/Fecha efectiva/), { target: { value: "2027-01-01" } });
  fireEvent.change(screen.getByLabelText(/Servicio contratado/), { target: { value: " Descarga " } });
  fireEvent.keyDown(screen.getByRole("combobox", { name: /Documento que/ }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: "Acuse" }));
  fireEvent.change(screen.getByLabelText(/Justificación/), { target: { value: version.motivo } });
  expect(guardar).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/Fecha efectiva/), { target: { value: "invalida" } });
  expect(guardar).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/Fecha efectiva/), { target: { value: version.fecha } });
  fireEvent.click(guardar);
  expect(await screen.findByRole("status")).toHaveTextContent("Versión 1 · 20/10/2026");
  expect(mock.rpc).toHaveBeenLastCalledWith("embarque_terminacion", { p_org: mock.org, p_embarque: id,
    p_datos: { fecha: version.fecha, documento: doc, alcance: "Descarga", motivo: version.motivo, revision: 0, solicitud: expect.any(String) } });
  fireEvent.click(screen.getByText("Registrar corrección"));
  expect(screen.getByLabelText(/Fecha efectiva/)).toHaveValue(version.fecha);
  fireEvent.click(screen.getByText("Cancelar"));
  expect(mock.rpc).toHaveBeenCalledTimes(2);
});

it("exige soporte vigente y actualiza el historial tras una revisión concurrente", async () => {
  mock.rpc.mockResolvedValueOnce({ data: { ...registro, vigente: false } })
    .mockResolvedValueOnce({ error: { message: "LC_SERVICIO_CAMBIO" } })
    .mockResolvedValue({ data: { vigente: true, historial: [{ ...version, id, revision: 2 }, version] } });
  inicio("captura");
  expect(await screen.findByRole("alert")).toHaveTextContent("El soporte cambió");
  fireEvent.click(screen.getByText("Registrar corrección"));
  fireEvent.keyDown(screen.getByRole("combobox", { name: /Documento que/ }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: "Acuse" }));
  fireEvent.change(screen.getByLabelText(/Justificación/), { target: { value: "Sustitución" } });
  fireEvent.click(screen.getByText("Guardar fecha de servicio"));
  await screen.findByText(/Otra persona actualizó/);
  fireEvent.click(screen.getByText("Actualizar"));
  await screen.findByText(/Versión 2/);
  expect(mock.rpc.mock.calls[1][1].p_datos.revision).toBe(1);
});

it("sin archivos guía a documentar primero", async () => {
  mock.rpc.mockResolvedValue({ data: inicial });
  inicio("captura", true);
  await screen.findByText(/Adjunta el soporte/);
  expect(screen.queryByRole("button")).toBeNull();
});

it("separa fecha de factura de cobro, abono y REP, y no infiere fecha contable", async () => {
  mock.rol = "contador";
  mock.rpc.mockResolvedValueOnce({ data: { ...reporte, filas: [], utilidad: null, margen: null } }).mockResolvedValue({ data: reporte });
  const renderizar = inicio("margen");
  await screen.findByText(/Utilidad N\/D/);
  expect(screen.getByText("Sin servicios registrados en este mes.")).toBeVisible();
  fireEvent.change(screen.getByLabelText(/Mes de terminación/), { target: { value: "10/2026" } });
  await screen.findByText(/Margen 60%/);
  expect(mock.rpc).toHaveBeenLastCalledWith("embarque_margen_servicio", { p_org: mock.org, p_mes: "2026-10-01", p_pagina: 0 });
  expect(screen.getByText(/Facturación ·/)).toHaveTextContent("07/11/2026");
  expect(screen.getByText(/Cobro registrado/)).toHaveTextContent("03/12/2026");
  expect(screen.getByText(/Abono bancario/)).toHaveTextContent("04/12/2026");
  expect(screen.getByText(/REP timbrado/)).toHaveTextContent("Sin registro");
  expect(screen.getByText(/periodo contable/)).toBeVisible();
  expect(screen.getByRole("link", { name: "Documentos de PRUEBA" })).toHaveAttribute("href", "/embarques/" + id + "?tab=documentos");
  mock.rol = "coordinador_logistico";
  renderizar();
  expect(screen.queryByText(/Margen 60%/)).toBeNull();
});

it("pagina los embarques de toda la empresa que todavía no tienen mes", async () => {
  mock.rol = "admin_org";
  mock.rpc.mockResolvedValue({ data: { ...reporte, pendientes: { cantidad: 26, filas: [{ id: doc, expediente: "PENDIENTE" }] },
    filas: [{ ...fila, utilidad: null, venta: null, costo: null, estado: "soporte" }], utilidad: null, margen: null } });
  inicio("margen");
  fireEvent.click(await screen.findByText(/Sin fecha de servicio/));
  expect(screen.getByText(/Revisar soporte/)).toBeVisible();
  fireEvent.click(screen.getByText("Siguientes"));
  await waitFor(() => expect(mock.rpc.mock.lastCall?.[1].p_pagina).toBe(1));
  fireEvent.click(await screen.findByText("Anteriores"));
  await waitFor(() => expect(mock.rpc.mock.lastCall?.[1].p_pagina).toBe(0));
});

it("deniega el acceso fuera del piloto y a un administrador de plataforma", () => {
  mock.piloto = false;
  const repetir = inicio("captura");
  mock.piloto = true;
  mock.rol = "super_admin";
  repetir();
  inicio("margen");
  expect(mock.rpc).not.toHaveBeenCalled();
});

it("rechaza un historial de otro embarque y oculta detalles de errores internos", async () => {
  mock.rpc.mockResolvedValueOnce({ data: registro });
  await expect(terminacionServicio(mock.org, doc)).rejects.toThrow("expediente seleccionado");
  for (const [message, texto] of [["LC_SERVICIO_DATOS", "Revisa la fecha"], ["LC_SERVICIO_SOPORTE", "archivo"],
    ["interno", "permisos"]]) {
    mock.rpc.mockResolvedValueOnce({ error: { message } });
    await expect(terminacionServicio(mock.org, id)).rejects.toThrow(texto);
  }
});
