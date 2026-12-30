import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { cambiarLecturas } from "../../services/mcpLecturas";
import { LecturasMcp } from "./LecturasMcp";

const mock = vi.hoisted(() => ({ rpc: vi.fn(), role: "admin_org" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mock.rpc } }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ role: mock.role }) }));

const sesion = { org: "11111111-1111-4111-8111-111111111111", persona: "22222222-2222-4222-8222-222222222222" };
const id = "33333333-3333-4333-8333-333333333333";
const revision = "44444444-4444-4444-8444-444444444444";
const acceso = { id, nombre: "Lectura de prueba", rol: "admin_org", modo: "clave" as const,
  vence: "2027-01-05T16:30:00Z", disponibles: ["lc_cuentas"], lecturas: [], revisionLecturas: null };
beforeEach(() => {
  mock.rpc.mockReset();
  mock.role = "admin_org";
});

async function abrir() {
  mock.rpc.mockResolvedValueOnce({ data: { accesos: [acceso] } });
  render(<LecturasMcp sesion={sesion} />);
  fireEvent.click(screen.getByRole("button", { name: "Revisar permisos de lectura" }));
  const casilla = await screen.findByRole("checkbox", { name: "Cuentas enmascaradas" });
  return { casilla, guardar: screen.getByRole("button", { name: "Guardar permisos de lectura" }) };
}

it("solo guarda los módulos elegidos e identifica la revisión anterior en cada cambio", async () => {
  const { casilla, guardar } = await abrir();
  expect(guardar).toBeDisabled();
  fireEvent.click(casilla);
  mock.rpc.mockResolvedValueOnce({ data: { lecturas: ["lc_cuentas"], revisionLecturas: revision } });
  fireEvent.click(guardar);
  await screen.findByText("Permisos de lectura actualizados.");
  expect(mock.rpc).toHaveBeenLastCalledWith("mcp_erp", { p_org: sesion.org, p_accion: "configurar_lecturas",
    p_datos: { id, lecturas: ["lc_cuentas"], revision: null } });
  fireEvent.click(screen.getByRole("checkbox"));
  mock.rpc.mockResolvedValueOnce({ data: { lecturas: [], revisionLecturas: id } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar permisos de lectura" }));
  await waitFor(() => expect(screen.getByRole("checkbox")).not.toBeChecked());
  expect(mock.rpc).toHaveBeenLastCalledWith("mcp_erp", { p_org: sesion.org, p_accion: "configurar_lecturas",
    p_datos: { id, lecturas: [], revision } });
});

it("requiere volver a consultar cuando cambia el permiso o el servidor devuelve una selección distinta", async () => {
  const { casilla, guardar } = await abrir();
  fireEvent.click(casilla);
  mock.rpc.mockResolvedValueOnce({ data: { lecturas: [], revisionLecturas: revision } });
  fireEvent.click(guardar);
  await screen.findByText(/No se pudieron confirmar/);
  expect(screen.queryByRole("checkbox")).toBeNull();
  await expect(cambiarLecturas(sesion, acceso, ["lc_no_disponible"])).rejects.toThrow("Consulta no disponible");
  expect(mock.rpc).toHaveBeenCalledTimes(2);
});

it("omite la administración para los demás roles", () => {
  mock.role = "contador";
  render(<LecturasMcp sesion={sesion} />);
  expect(screen.queryByRole("button")).toBeNull();
  expect(mock.rpc).not.toHaveBeenCalled();
});

it("muestra el estado sin conexiones y permite actualizarlo", async () => {
  mock.rpc.mockResolvedValue({ data: { accesos: [] } });
  render(<LecturasMcp sesion={sesion} />);
  fireEvent.click(screen.getByRole("button"));
  await screen.findByText(/No hay conexiones vigentes/);
  expect(screen.getByRole("button", { name: "Actualizar permisos" })).toBeEnabled();
});
