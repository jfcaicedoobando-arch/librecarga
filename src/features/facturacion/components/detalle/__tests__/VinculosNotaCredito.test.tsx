import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VinculosNotaCredito } from "../VinculosNotaCredito";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), invalidar: vi.fn(), vigente: true }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock("../../../hooks/invalidarTrasTimbrado", () => ({ invalidarTrasTimbrado: mocks.invalidar }));
vi.mock("@/lib/auth/authOperationScope", () => ({
  captureAuthOperationScope: () => ({ organizationId: "org", isCurrent: () => mocks.vigente }),
}));

const factura = "00000000-0000-4000-8000-000000000001";
const nota = "00000000-0000-4000-8000-000000000002";
const acuse = "00000000-0000-4000-8000-000000000003";
const motivo = "Cotejo de los dos XML y las bases de IVA del complemento.";
const revision = "a".repeat(64);
const comun = { expediente: "EXP-373", vinculado: false };
const disponible = {
  factura, folio: "F1053", nota, folioNota: "NC25", revision, moneda: "USD",
  estado: "disponible", bloqueos: [], acuse: null,
  renglones: [
    { ...comun, renglon: 1, concepto: "00000000-0000-4000-8000-000000000004", descripcion: "Flete",
      descripcionFactura: "Flete marítimo", clave: "78101702", base: "251.10", baseFactura: "8370.00" },
    { ...comun, renglon: 2, concepto: "00000000-0000-4000-8000-000000000005", descripcion: "Destino",
      descripcionFactura: "Cargos destino", clave: "81141601", base: "3.75", baseFactura: "125" },
  ],
};
const vinculada = { ...disponible, estado: "vinculada", acuse,
  renglones: disponible.renglones.map(r => ({ ...r, vinculado: true })) };
const confirmar = () => screen.queryByRole("button", { name: "Confirmar vínculos" });

function abrir(organizacion = "org") {
  const qc = new QueryClient();
  render(<QueryClientProvider client={qc}>
    <VinculosNotaCredito factura={factura} nota={nota} organizacion={organizacion} cerrar={vi.fn()} />
  </QueryClientProvider>);
  return qc;
}

async function revisar() {
  const texto = await screen.findByRole("textbox", { name: /Motivo y documentos/ });
  expect(confirmar()).toBeDisabled();
  fireEvent.change(texto, { target: { value: "   Un motivo corto   " } });
  fireEvent.click(screen.getByRole("checkbox", { name: /Cotejé ambos/ }));
  expect(confirmar()).toBeDisabled();
  fireEvent.change(texto, { target: { value: motivo } });
  return screen.getByRole("button", { name: "Confirmar vínculos" });
}

describe("Vínculos históricos de una nota de crédito", () => {
  beforeEach(() => {
    mocks.rpc.mockReset();
    mocks.invalidar.mockReset();
    mocks.vigente = true;
  });

  it("muestra ambas bases, confirma una sola revisión y actualiza la utilidad", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: disponible }).mockResolvedValueOnce({ data: vinculada });
    const qc = abrir();
    const guardar = await revisar();
    expect(screen.getByText("USD 251.10")).toBeInTheDocument();
    expect(screen.getByText("USD 3.75")).toBeInTheDocument();
    expect(screen.getAllByText(/EXP-373/)).toHaveLength(2);
    expect(mocks.rpc).toHaveBeenCalledWith("revisar_vinculos_nc", { p_factura: factura, p_nota: nota });
    act(() => { guardar.click(); guardar.click(); });
    expect(await screen.findByText(new RegExp(acuse))).toBeVisible();
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
    expect(mocks.rpc).toHaveBeenLastCalledWith("confirmar_vinculos_nc",
      { p_factura: factura, p_nota: nota, p_revision: revision, p_motivo: motivo });
    expect(mocks.invalidar).toHaveBeenCalledWith(qc, factura);
    expect(confirmar()).toBeNull();
  });

  it("omite la confirmación ante coincidencias ambiguas", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { ...disponible, estado: "bloqueada", bloqueos: ["ambiguo"] } });
    abrir();
    expect(await screen.findByRole("alert")).toHaveTextContent("varias coincidencias");
    expect(confirmar()).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("ante una respuesta perdida sólo relee y recupera el acuse", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: disponible }).mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ data: vinculada });
    abrir();
    fireEvent.click(await revisar());
    expect(await screen.findByText(new RegExp(acuse))).toBeVisible();
    expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual([
      "revisar_vinculos_nc", "confirmar_vinculos_nc", "revisar_vinculos_nc",
    ]);
    expect(confirmar()).toBeNull();
  });

  it("permite consultar un vínculo original sin acuse sin ofrecer una segunda aplicación", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { ...vinculada, acuse: null } });
    abrir();
    expect(await screen.findByText(/ya están vinculados/)).toBeVisible();
    expect(confirmar()).toBeNull();
    expect(mocks.rpc).toHaveBeenCalledOnce();
  });

  it("no confunde una confirmación sin acuse con una corrección aplicada", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: disponible })
      .mockResolvedValueOnce({ data: { ...vinculada, acuse: null } })
      .mockResolvedValueOnce({ error: { code: "offline" } });
    abrir();
    fireEvent.click(await revisar());
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudieron comprobar");
    expect(mocks.rpc).toHaveBeenLastCalledWith("revisar_vinculos_nc", { p_factura: factura, p_nota: nota });
    expect(confirmar()).toBeNull();
    expect(screen.queryByText(/ya están vinculados/)).toBeNull();
  });

  it("descarta la autorización y el motivo al cambiar la versión", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: disponible }).mockResolvedValueOnce({ error: { message: "MCP_VERSION" } })
      .mockResolvedValueOnce({ data: { ...disponible, revision: "b".repeat(64) } });
    abrir();
    fireEvent.click(await revisar());
    expect(await screen.findByText(/Cambió la información/)).toBeVisible();
    expect(await screen.findByRole("checkbox")).not.toBeChecked();
    expect(screen.getByRole("textbox")).toHaveValue("");
    expect(confirmar()).toBeDisabled();
  });

  it("no expone resultados de otro documento ni acepta una respuesta parcial", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { ...disponible, factura: nota } })
      .mockResolvedValueOnce({ data: { ...disponible, renglones: [] } });
    abrir();
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudieron comprobar");
    fireEvent.click(screen.getByRole("button", { name: "Consultar estado" }));
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudieron comprobar");
    expect(confirmar()).toBeNull();
  });

  it("oculta la acción cuando se retira el permiso", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: disponible }).mockResolvedValueOnce({ error: { code: "42501" } });
    abrir();
    fireEvent.click(await revisar());
    expect(await screen.findByRole("alert")).toHaveTextContent("No tienes permiso");
    expect(confirmar()).toBeNull();
  });

  it("descarta una confirmación si cambia la sesión antes del clic", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: disponible });
    abrir();
    const boton = await revisar();
    mocks.vigente = false;
    fireEvent.click(boton);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });

  it("no consulta si la factura pertenece a otra organización", () => {
    abrir("otra");
    expect(screen.getByRole("alert")).toHaveTextContent("Cambió la sesión");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
