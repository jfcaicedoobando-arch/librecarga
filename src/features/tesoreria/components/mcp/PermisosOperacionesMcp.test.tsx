import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { PermisosOperacionesMcp } from "./PermisosOperacionesMcp";
import { operacionesMcp } from "../../services/operacionesMcp";
import type { AccesoMcp } from "../../services/mcp";

const mock = vi.hoisted(() => ({ role: "contador", rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mock.rpc } }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ role: mock.role }) }));

const id = "11111111-1111-4111-8111-111111111111", revision = "22222222-2222-4222-8222-222222222222";
const acceso: AccesoMcp = {
  id, nombre: "Prueba", estado: "conectada", modo: "oauth", preparar: true, creado: "2026-12-28",
  vence: "2027-01-04", ultimo_uso: null, pendientes: 0, revocado: null, renovacion_de: null,
};
const disponibles = ["vincular", "reaprobar"];
const opciones = { disponibles, permisos: [], revision: null };
const nombre = /Permisos de embarques en Prueba/;
const boton = () => screen.getByRole("button", { name: nombre });
const guardar = () => screen.getByRole("button", { name: "Guardar en esta conexión" });
function abrir(extra: Partial<AccesoMcp> = {}) {
  render(<PermisosOperacionesMcp acceso={{ ...acceso, ...extra }} empresa="Compañía de prueba" ocupado={false} />);
}

beforeEach(() => { mock.role = "contador"; mock.rpc.mockReset(); });

it("pide permiso por acción únicamente al guardar y permite revocarlo con la revisión vigente", async () => {
  const elegidos = ["reaprobar"];
  const activa = { ...opciones, permisos: elegidos, revision };
  mock.rpc.mockResolvedValueOnce({ data: opciones }).mockResolvedValueOnce({ data: activa })
    .mockResolvedValueOnce({ data: activa }).mockResolvedValueOnce({ data: { ...opciones, revision } });
  abrir();
  expect(mock.rpc).not.toHaveBeenCalled();
  fireEvent.click(boton());
  expect(await screen.findByRole("alertdialog")).toHaveTextContent("lc.operaciones");
  expect(screen.queryByLabelText(/Cerrar embarques/)).toBeNull();
  expect(guardar()).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/Volver a aprobar/));
  expect(mock.rpc).toHaveBeenCalledTimes(1);
  expect(guardar()).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/Confirmo que mi cliente/));
  fireEvent.click(guardar());
  expect(await screen.findByRole("status")).toHaveTextContent("Permisos guardados");
  expect(mock.rpc).toHaveBeenNthCalledWith(2, "configurar_operaciones_mcp",
    { p_acceso: id, p_permisos: elegidos, p_revision: null });
  fireEvent.click(boton());
  const concedido = await screen.findByLabelText(/Volver a aprobar/);
  expect(concedido).toBeChecked();
  fireEvent.click(concedido);
  fireEvent.click(guardar());
  await waitFor(() => expect(mock.rpc).toHaveBeenCalledTimes(4));
  expect(mock.rpc).toHaveBeenLastCalledWith("configurar_operaciones_mcp",
    { p_acceso: id, p_permisos: [], p_revision: revision });
  expect(await screen.findByRole("status")).toHaveTextContent("Permisos guardados");
});

it("cancelar o perder la versión no concede permisos", async () => {
  mock.role = "admin_org";
  mock.rpc.mockResolvedValue({ data: { ...opciones, disponibles: ["cerrar"] } });
  abrir({ modo: "clave" });
  fireEvent.click(boton());
  fireEvent.click(await screen.findByLabelText(/Cerrar embarques/));
  fireEvent.click(screen.getByText("Cancelar"));
  expect(mock.rpc).toHaveBeenCalledTimes(1);
  fireEvent.click(boton());
  fireEvent.click(await screen.findByLabelText(/Cerrar embarques/));
  fireEvent.click(screen.getByLabelText(/Confirmo que mi cliente/));
  mock.rpc.mockResolvedValueOnce({ error: { message: "MCP_VERSION" } });
  fireEvent.click(guardar());
  expect(await screen.findByRole("status")).toHaveTextContent("No se pudo comprobar");
  expect(mock.rpc).toHaveBeenCalledTimes(3);
});

it("vincular compras no habilita el vínculo de notas de crédito de venta", async () => {
  const permisos = ["vincular"];
  const activa = { disponibles: [...disponibles, "atribuir_nc"], permisos, revision };
  const elegidos = [...permisos, "atribuir_nc"];
  mock.rpc.mockResolvedValueOnce({ data: activa }).mockResolvedValueOnce({ data: { ...activa, permisos: elegidos } });
  abrir();
  fireEvent.click(boton());
  const nc = await screen.findByLabelText(/vincular conceptos de notas de crédito/);
  expect(screen.getByLabelText(/Vincular costos/)).toBeChecked();
  expect(nc).not.toBeChecked();
  fireEvent.click(nc);
  expect(guardar()).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/Confirmo que mi cliente/));
  fireEvent.click(guardar());
  expect(await screen.findByRole("status")).toHaveTextContent("Permisos guardados");
  expect(mock.rpc).toHaveBeenLastCalledWith("configurar_operaciones_mcp",
    { p_acceso: id, p_permisos: elegidos, p_revision: revision });
});

it("no ofrece decisiones a un lector ni a un rol no autorizado", () => {
  abrir({ modular: true });
  abrir({ preparar: false });
  mock.role = "tesorero";
  abrir();
  expect(screen.queryByRole("button", { name: nombre })).toBeNull();
  expect(mock.rpc).not.toHaveBeenCalled();
});

it("rechaza selecciones ajenas a la revisión y comprueba el acuse de escritura", async () => {
  const actual = { permisos: [], revision: null, disponibles: ["cerrar" as const] };
  await expect(operacionesMcp(id, { actual, elegidos: ["vincular"] })).rejects.toThrow("Permiso inválido");
  expect(mock.rpc).not.toHaveBeenCalled();
  mock.rpc.mockResolvedValue({ data: actual });
  await expect(operacionesMcp(id, { actual, elegidos: ["cerrar"] })).rejects.toThrow("No se pudo comprobar");
});

it("concede la primera aprobación sin habilitar la captura, los pagos ni la reaprobación", async () => {
  const permisos = ["aprobar_inicial"];
  const lectura = { ...opciones, disponibles: [...disponibles, "capturar_nacional", "aprobar_inicial", "aplicar_remanente"] };
  mock.rpc.mockResolvedValueOnce({ data: lectura }).mockResolvedValueOnce({ data: { ...lectura, permisos, revision } });
  abrir();
  fireEvent.click(boton());
  fireEvent.click(await screen.findByLabelText(/Aprobar por primera vez/));
  expect(screen.getByLabelText(/Capturar compras/)).not.toBeChecked();
  expect(screen.getByLabelText(/Aplicar remanentes/)).not.toBeChecked();
  expect(screen.getByLabelText(/Volver a aprobar/)).not.toBeChecked();
  expect(guardar()).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/Confirmo que mi cliente/));
  fireEvent.click(guardar());
  expect(await screen.findByRole("status")).toHaveTextContent("Permisos guardados");
  expect(mock.rpc).toHaveBeenLastCalledWith("configurar_operaciones_mcp",
    { p_acceso: id, p_permisos: permisos, p_revision: null });
});
