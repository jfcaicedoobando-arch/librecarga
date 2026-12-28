import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { ComparativoMxn, VistaRep } from "../../../services/sustitucionRep";
import { SustituirRep } from "../SustituirRep";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
vi.mock("@/lib/observability/reportCaughtError", () => ({ reportCaughtError: vi.fn() }));
const vista: VistaRep = { original: "ORIGINAL", sustituto: null, factura: "factura", revision: "r1",
  fecha: "2026-08-14", parcialidad: 1, moneda: "MXN", divisa: "USD", recibido: 23141.03,
  aplicado: 1356.45, saldo: 0, equivalencia: 0.0586166649, anterior: 23144.70, fase: "preparada" };
const comparativoMxn: ComparativoMxn = {
  factura: { total: 1356.45, iva: 187.10, cp: "06000" },
  cpOriginal: "06000", cpVigente: "06100",
  original: { ivaMxn: 3192.36, ivaUsd: 187.096, equivalencia: 0.0586073716 },
  estimacion: { base: 1169.35, tasa: 0.16, ivaUsd: 187.096, antes: "3191.856792", ivaMxn: 3191.86 },
};
function abrir(datos: VistaRep) {
  invoke.mockResolvedValueOnce({ data: datos });
  render(<QueryClientProvider client={new QueryClient()}>
    <SustituirRep id="cobro" uuid="original" factura="factura" folio="P21" cerrar={vi.fn()} />
  </QueryClientProvider>);
}
beforeEach(() => { invoke.mockReset(); });

it("distingue el IVA de la factura del estimado en pesos y explica la fuente del nuevo CP", async () => {
  abrir({ ...vista, comparativoMxn });
  const zona = within(await screen.findByRole("region", { name: /Comparación de factura/ }));
  expect(zona.getByText("USD 1,356.45")).toBeVisible();
  expect(zona.getByText("IVA · USD 187.10")).toBeVisible();
  expect(zona.getByText("IVA · MXN 3,192.36")).toBeVisible();
  expect(zona.getByText("IVA · MXN 3,191.86 estimado")).toBeVisible();
  expect(zona.getByText(/USD 187.096.*3191.856792/)).toHaveTextContent("A centavos son MXN 3,191.86");
  expect(zona.getAllByText("CP emisor · 06000")).toHaveLength(2);
  expect(zona.getByText("CP emisor · 06100")).toBeVisible();
  expect(zona.getByText(/perfil vigente del emisor en Facturapi/)).toBeVisible();
  expect(screen.getByText("MXN -3.67")).toBeVisible();
  expect(screen.getByRole("button", { name: "Timbrar sustituto" })).toBeDisabled();
  expect(invoke).toHaveBeenCalledOnce();
});

it("si faltan fuentes, indica qué revisar y nunca usa cero ni el CP histórico como sustituto", async () => {
  abrir({ ...vista, comparativoMxn: { ...comparativoMxn, cpVigente: null, factura: null, original: null, estimacion: null } });
  const zona = within(await screen.findByRole("region", { name: /Comparación de factura/ }));
  expect(zona.getByText(/Revisa el XML de la factura/)).toBeVisible();
  expect(zona.getByText(/Verifica el RFC/)).toBeVisible();
  expect(zona.getByText(/desglose del IVA/)).toBeVisible();
  expect(zona.queryByText(/IVA · (USD|MXN) 0.00/)).toBeNull();
  expect(zona.getAllByText("CP emisor · 06000")).toHaveLength(1);
  expect(invoke).toHaveBeenCalledOnce();
});

it("al recuperar solo permite consultar, incluso si aparece una vista anterior a la reserva", async () => {
  abrir({ ...vista, comparativoMxn });
  invoke.mockRejectedValueOnce(new Error("Sin respuesta"))
    .mockResolvedValueOnce({ data: { ...vista, fase: "emitiendo", pendiente: "Revisa el CP de expedición del XML." } })
    .mockResolvedValueOnce({ data: vista });
  fireEvent.click(await screen.findByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Timbrar sustituto" }));
  fireEvent.click(await screen.findByText("Actualizar estado"));
  expect(await screen.findByText(/Revisa el CP de expedición del XML/)).toBeVisible();
  expect(screen.queryByRole("checkbox")).toBeNull();
  fireEvent.click(screen.getByText("Actualizar estado"));
  expect(await screen.findByRole("alert")).toHaveTextContent("No vuelvas a timbrar");
  expect(screen.queryByText("Timbrar sustituto")).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(invoke.mock.calls.map(([, r]) => r.body.sustitucion)).toEqual(["vista", "timbrar", "consultar", "consultar"]);
  expect(invoke.mock.calls[1][1].body).toEqual({ pago_id: "cobro", original: "ORIGINAL", revision: "r1",
    sustitucion: "timbrar", confirmar: true, sustituto: null });
});
