import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { usePermisosRepMcp } from "../../hooks/usePermisosRepMcp";
import type { AccesoMcp } from "../../services/mcp";
import { ConexionesMcp } from "./ConexionesMcp";

const mock = vi.hoisted(() => ({ rpc: vi.fn(), role: "contador" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mock.rpc } }));
vi.mock("@/hooks/shared/usePermissions", () => ({
  usePermissions: () => ({ role: mock.role, canEmitirFactura: mock.role !== "tesorero" }),
}));

const sesion = { org: "11111111-1111-4111-8111-111111111111", persona: "22222222-2222-4222-8222-222222222222" };
const id = "33333333-3333-4333-8333-333333333333";
const nueva = "44444444-4444-4444-8444-444444444444";
const fecha = "2026-12-29T16:30:00Z";
const acceso: AccesoMcp = {
  id, nombre: "Codex", estado: "conectada", modo: "clave", preparar: true, creado: fecha,
  vence: "2027-01-05T16:30:00Z", ultimo_uso: fecha, pendientes: 0, revocado: null, renovacion_de: null,
};
const panel = { empresa: "Empresa de prueba", rfc: "AAA010101AAA" };
const consulta = { p_org: sesion.org, p_acceso: null, p_habilitado: null };
const activacion = { p_org: sesion.org, p_acceso: id, p_habilitado: true };
const rpcFiscal = "mcp_permiso_rep";
const rpcAgrupado = "mcp_permiso_rep_agrupado";
const activar = /Habilitar sustitución de REP/;
const quitar = /Quitar permiso de sustitución de REP/;
const llamadas = () => mock.rpc.mock.calls.filter(([rpc]) => rpc === rpcFiscal).map(([, args]) => args);

beforeEach(() => {
  mock.rpc.mockReset();
  mock.role = "contador";
});

function abrir(accesos: object[], permisos = vi.fn().mockResolvedValue({ data: { accesos: [] } }),
  agrupado = vi.fn().mockResolvedValue({ data: { accesos: [] } })) {
  mock.rpc.mockImplementation(async (rpc, args) => {
    if (rpc === "mcp_erp" && args.p_accion === "conexiones") return { data: { ...panel, accesos } };
    if (rpc === rpcFiscal) return permisos(args);
    if (rpc === rpcAgrupado) return agrupado(args);
    throw new Error("Operación no esperada");
  });
  const client = new QueryClient();
  const view = () => <QueryClientProvider client={client}><ConexionesMcp sesion={sesion} /></QueryClientProvider>;
  const ui = render(view());
  return () => ui.rerender(view());
}

it("autoriza únicamente la conexión elegida y explica las dos decisiones sin heredar el permiso al renovar", async () => {
  const permisos = vi.fn().mockResolvedValueOnce({ data: { accesos: [id] } })
    .mockResolvedValueOnce({ data: { accesos: [id, nueva] } })
    .mockResolvedValueOnce({ data: { accesos: [id] } });
  abrir([acceso, { ...acceso, id: nueva, renovacion_de: id }], permisos);
  const habilitar = await screen.findByRole("button", { name: activar });
  expect(habilitar).toHaveAccessibleName(/44444444/);
  expect(screen.getByRole("button", { name: quitar })).toHaveAccessibleName(/33333333/);
  fireEvent.click(habilitar);
  const dialogo = screen.getByRole("alertdialog");
  expect(dialogo).toHaveTextContent("Codex · 44444444 · Empresa de prueba · AAA010101AAA");
  expect(dialogo).toHaveTextContent("autoriza timbrar el REP sustituto");
  expect(dialogo).toHaveTextContent("autoriza solicitar la cancelación del original");
  expect(dialogo).toHaveTextContent("no permite transferir dinero ni se conserva al renovar");
  expect(llamadas()).toEqual([consulta]);
  fireEvent.click(within(dialogo).getByText("Cancelar"));
  expect(llamadas()).toEqual([consulta]);
  fireEvent.click(habilitar);
  fireEvent.click(screen.getByRole("button", { name: "Habilitar solo esta conexión" }));
  await screen.findByText(/Permiso concedido/);
  expect(screen.getAllByText("Sustitución de REP habilitada")).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: /Quitar permiso.*44444444/ }));
  fireEvent.click(screen.getByRole("button", { name: "Quitar permiso" }));
  await screen.findByText(/Permiso de sustitución de REP retirado/);
  expect(screen.getByRole("button", { name: quitar })).toHaveAccessibleName(/33333333/);
  expect(llamadas()).toEqual([consulta, { ...activacion, p_acceso: nueva },
    { ...activacion, p_acceso: nueva, p_habilitado: false }]);
});

it("OAuth indica el alcance adicional y al perder el rol se retira el diálogo", async () => {
  const actualizar = abrir([{ ...acceso, modo: "oauth" }]);
  fireEvent.click(await screen.findByRole("button", { name: activar }));
  expect(screen.getByRole("alertdialog")).toHaveTextContent("lc.rep");
  mock.role = "tesorero";
  actualizar();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(screen.queryByRole("button", { name: activar })).toBeNull();
  expect(llamadas()).toEqual([consulta]);
});

it("no ofrece el permiso para claves de solo consulta, expiradas o revocadas", async () => {
  abrir([{ ...acceso, preparar: false }, { ...acceso, id: nueva, estado: "revocada", revocado: fecha },
    { ...acceso, id: sesion.org, estado: "expirada" }]);
  await screen.findByText("Conexiones activas (1 de 5)");
  expect(screen.queryByRole("button", { name: activar })).toBeNull();
  expect(llamadas()).toEqual([]);
  expect(mock.rpc.mock.calls.some(([rpc]) => rpc === rpcAgrupado)).toBe(false);
});

it("separa REP agrupado de sustitución y no transfiere el permiso al renovar", async () => {
  const permisos = vi.fn().mockResolvedValue({ data: { accesos: [nueva] } });
  const agrupado = vi.fn().mockResolvedValueOnce({ data: { accesos: [id] } })
    .mockResolvedValueOnce({ data: { accesos: [id, nueva] } })
    .mockResolvedValueOnce({ data: { accesos: [id] } });
  abrir([acceso, { ...acceso, id: nueva, renovacion_de: id }], permisos, agrupado);
  const habilitar = await screen.findByRole("button", { name: /Habilitar REP agrupado/ });
  expect(habilitar).toHaveAccessibleName(/44444444/);
  expect(screen.getByRole("button", { name: quitar })).toHaveAccessibleName(/44444444/);
  expect(screen.getByRole("button", { name: /Quitar permiso de REP agrupado/ })).toHaveAccessibleName(/33333333/);
  fireEvent.click(habilitar);
  const dialogo = screen.getByRole("alertdialog");
  expect(dialogo).toHaveTextContent(/independiente del permiso de sustitución/);
  expect(dialogo).toHaveTextContent(/no permite transferir dinero ni se conserva al renovar/);
  expect(dialogo).toHaveTextContent(/SAT y el ERP anterior/);
  expect(agrupado.mock.calls).toEqual([[consulta]]);
  fireEvent.click(within(dialogo).getByText("Cancelar"));
  expect(agrupado.mock.calls).toEqual([[consulta]]);
  fireEvent.click(habilitar);
  fireEvent.click(screen.getByRole("button", { name: "Habilitar solo esta conexión" }));
  await screen.findByText(/REP agrupado autorizado/);
  expect(screen.getAllByText("REP agrupado habilitado")).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: /Quitar permiso de REP agrupado.*44444444/ }));
  fireEvent.click(screen.getByRole("button", { name: "Quitar permiso" }));
  await screen.findByText(/Permiso de REP agrupado retirado/);
  expect(screen.getByRole("button", { name: quitar })).toHaveAccessibleName(/44444444/);
  expect(screen.getByRole("button", { name: /Habilitar REP agrupado/ })).toHaveAccessibleName(/44444444/);
  expect(agrupado.mock.calls).toEqual([[consulta], [{ ...activacion, p_acceso: nueva }],
    [{ ...activacion, p_acceso: nueva, p_habilitado: false }]]);
  expect(llamadas()).toEqual([consulta]);
});

it("pide los alcances OAuth y retira el control de REP agrupado si cambia el rol", async () => {
  const actualizar = abrir([{ ...acceso, modo: "oauth" }]);
  fireEvent.click(await screen.findByRole("button", { name: /Habilitar REP agrupado/ }));
  expect(screen.getByRole("alertdialog")).toHaveTextContent(/lc.read, lc.prepare y lc.rep/);
  mock.role = "tesorero";
  actualizar();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(screen.queryByRole("button", { name: /Habilitar REP agrupado/ })).toBeNull();
});

it("un error al leer REP agrupado oculta ese permiso sin inferirlo de sustitución", async () => {
  abrir([acceso], vi.fn().mockResolvedValue({ data: { accesos: [id] } }),
    vi.fn().mockResolvedValue({ error: { message: "MCP_ACCESO" } }));
  await screen.findByText(/No se pudo verificar el permiso de REP agrupado/);
  expect(screen.queryByRole("button", { name: /REP agrupado/ })).toBeNull();
  expect(screen.getByRole("button", { name: quitar })).toBeEnabled();
});

it("valida cada conexión aunque otra del mismo usuario permita propuestas", async () => {
  mock.rpc.mockResolvedValue({ data: { accesos: [] } });
  const client = new QueryClient();
  const claves = [acceso, { ...acceso, id: nueva, preparar: false }];
  const { result } = renderHook(() => usePermisosRepMcp(sesion, claves), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await waitFor(() => expect(result.current.accesos).toEqual([]));
  await expect(result.current.cambiar(nueva, true)).rejects.toThrow(/Actualiza las conexiones/);
  expect(llamadas()).toEqual([consulta]);
});

it("el rechazo fiscal oculta controles sin impedir administrar la clave", async () => {
  const permisos = vi.fn().mockResolvedValueOnce({ data: { accesos: [id] } })
    .mockResolvedValue({ error: { message: "MCP_ACCESO" } });
  abrir([acceso], permisos);
  await screen.findByRole("button", { name: quitar });
  fireEvent.click(screen.getByRole("button", { name: "Actualizar conexiones" }));
  await screen.findByText(/No se pudieron verificar los permisos/);
  expect(screen.getByRole("button", { name: "Renovar acceso" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: activar })).toBeNull();
  expect(screen.queryByRole("button", { name: quitar })).toBeNull();
  expect(llamadas()).toEqual([consulta, consulta]);
});

it("si falta la confirmación vuelve a leer el permiso sin repetir la escritura", async () => {
  const permisos = vi.fn().mockResolvedValueOnce({ data: { accesos: [] } })
    .mockResolvedValueOnce({ data: { accesos: [nueva] } })
    .mockResolvedValueOnce({ data: { accesos: [id] } });
  abrir([acceso], permisos);
  fireEvent.click(await screen.findByRole("button", { name: activar }));
  fireEvent.click(screen.getByRole("button", { name: "Habilitar solo esta conexión" }));
  await waitFor(() => expect(screen.getByRole("button", { name: quitar })).toBeEnabled());
  expect(llamadas()).toEqual([consulta, activacion, consulta]);
  expect(screen.queryByText(/Permiso concedido/)).toBeNull();
});
