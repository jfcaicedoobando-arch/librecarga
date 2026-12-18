import { expect, it, vi } from "vitest";
import { precargarRutasFrecuentes } from "../appRoutes.lazy";

const cargarClientes = vi.hoisted(() => vi.fn());
vi.mock("@/features/cliente/routes/Clientes", () => {
  cargarClientes();
  return { default: () => null };
});

it("para una ruta desconocida evita cargar Clientes y para su enlace sí prepara el módulo", async () => {
  precargarRutasFrecuentes("/sin-ruta");
  await vi.dynamicImportSettled();
  expect(cargarClientes).not.toHaveBeenCalled();
  precargarRutasFrecuentes("/clientes");
  await vi.dynamicImportSettled();
  expect(cargarClientes).toHaveBeenCalledOnce();
});
