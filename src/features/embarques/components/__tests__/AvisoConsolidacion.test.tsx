import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { AvisoConsolidacion } from "../AvisoConsolidacion";
import { useConsolidacionEmbarque } from "../../hooks/useConsolidacionEmbarque";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/hooks/shared/useOrgActiva", () => ({ useOrgActiva: () => ({ organizationId: org }) }));

const org = "11111111-1111-4111-8111-111111111111";
const origen = { id: "22222222-2222-4222-8222-222222222222", folio: "IMP001" };
const destino = { id: "33333333-3333-4333-8333-333333333333", folio: "IMP002" };
function abrir(id: string, empresa = org) {
  const client = new QueryClient();
  function AvisoConConsulta() {
    const consulta = useConsolidacionEmbarque(empresa, id);
    return <AvisoConsolidacion org={empresa} id={id} consulta={consulta} />;
  }
  render(<MemoryRouter><QueryClientProvider client={client}>
    <AvisoConConsulta />
  </QueryClientProvider></MemoryRouter>);
  return client;
}

beforeEach(() => { rpc.mockReset().mockResolvedValue({ data: { origen, destino } }); });

it.each([
  [origen, destino, "Cancelado por duplicidad"], [destino, origen, "Expediente consolidado"],
] as const)("identifica la relación de %j y enlaza al otro expediente", async (actual, otro, titulo) => {
  abrir(actual.id);
  expect(await screen.findByText(titulo)).toBeVisible();
  expect(screen.getByRole("link", { name: otro.folio })).toHaveAttribute("href", "/embarques/" + otro.id);
  expect(rpc).toHaveBeenCalledWith("embarque_consolidacion", { p_org: org, p_embarque: actual.id });
});

it("presenta el origen documental como antecedente", async () => {
  rpc.mockResolvedValue({ data: { origen, destino, modalidad: "documental" } });
  abrir(origen.id);
  expect(await screen.findByText("Antecedente de fusión documental")).toBeVisible();
  expect(screen.getByRole("link", { name: destino.folio })).toBeVisible();
});

it("no etiqueta una cancelación ordinaria sin relación", async () => {
  rpc.mockResolvedValue({ data: null });
  const client = abrir(origen.id);
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(rpc).toHaveBeenCalledOnce();
  expect(screen.queryByRole("status")).toBeNull();
});

it("descarta la respuesta si los dos expedientes son ajenos", async () => {
  abrir("44444444-4444-4444-8444-444444444444");
  expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo comprobar");
  expect(screen.queryByRole("link")).toBeNull();
});

it("recupera la relación al reintentar una lectura fallida", async () => {
  rpc.mockResolvedValueOnce({ data: null, error: new Error("Fallo temporal") });
  abrir(origen.id);
  fireEvent.click(await screen.findByRole("button", { name: "Reintentar" }));
  expect(await screen.findByRole("link", { name: destino.folio })).toHaveAttribute("href", "/embarques/" + destino.id);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(rpc).toHaveBeenCalledTimes(2);
});

it("no consulta expedientes de otra organización", () => {
  abrir(origen.id, "otra");
  expect(rpc).not.toHaveBeenCalled();
});
