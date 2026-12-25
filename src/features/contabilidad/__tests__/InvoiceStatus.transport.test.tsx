import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { resetSessionCaches } from "@/lib/auth/sessionCacheRegistry";
import { InvoiceStatus } from "../InvoiceStatus";
import { bridge } from "../services/bridge";

const fixture = vi.hoisted(() => ({
  fetch: vi.fn<typeof fetch>(), onError: vi.fn(), userId: "u1", orgRole: "contador", org: "org-A",
}));
vi.mock("@/lib/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: fixture.userId }, effectiveRole: "contador", orgRole: fixture.orgRole }),
}));
vi.mock("@/lib/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ organizationId: fixture.org }),
}));
vi.mock("@/lib/auth/authOperationScope", () => ({
  captureAuthOperationScope: () => ({ organizationId: fixture.org, assertCurrent: vi.fn() }),
}));
// SDK y QueryCache reales. Sólo sustituimos el transporte y la sesión.
vi.mock("@/integrations/supabase/client", async () => {
  const { createClient } = await import("@supabase/supabase-js");
  return { supabase: createClient("https://bridge.invalid", "fixture-key", {
    accessToken: () => Promise.resolve("fixture"),
    global: { fetch: fixture.fetch },
  }) };
});

const id = "02787a47-5719-4cef-a2b0-4f29df48ceac";
const other = "a40d5121-2892-427c-ac3a-a060feae093d";
const ok = (polizaId: string, kind = "sale") => Response.json({
  linked: true, events: [{ kind, source: id, status: "linked", polizaId }],
});
const network = () => new TypeError("Failed to fetch https://secret.invalid/?token=private");
const refresh = () => fireEvent.click(screen.getByRole("button", { name: "Actualizar estado" }));
const retry = () => fireEvent.click(screen.getByRole("button", { name: "Volver a consultar" }));

function mount(kind: "sale" | "purchase" = "sale") {
  const client = new QueryClient({ queryCache: new QueryCache({ onError: fixture.onError }) });
  const component = (invoice: string) => <MemoryRouter>
    <QueryClientProvider client={client}><InvoiceStatus id={invoice} kind={kind} /></QueryClientProvider>
  </MemoryRouter>;
  const view = render(component(id));
  return { client, update: (invoice = id) => view.rerender(component(invoice)), unmount: view.unmount };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  fixture.fetch.mockReset();
  fixture.onError.mockReset();
  fixture.userId = "u1";
  fixture.orgRole = "contador";
});

it.each(["sale", "purchase"] as const)("cancela al cambiar de documento o salir de %s", async (kind) => {
  fixture.fetch.mockImplementation((_url, init) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(network()));
  }));
  const { update, unmount } = mount(kind);
  await waitFor(() => expect(fixture.fetch).toHaveBeenCalledTimes(1));
  const first = fixture.fetch.mock.calls[0][1]!;
  expect(JSON.parse(String(first.body))).toEqual({ action: kind, id, org: fixture.org });
  update(other);
  await waitFor(() => expect(fixture.fetch).toHaveBeenCalledTimes(2));
  expect(first.signal?.aborted).toBe(true);
  unmount();
  expect(fixture.fetch.mock.calls[1][1]?.signal?.aborted).toBe(true);
  expect(fixture.onError).not.toHaveBeenCalled();
});

it.each([
  ["sale", 11, network()], ["purchase", 29, new DOMException("private", "AbortError")],
] as const)("cancela %s si pagehide llega %i ms después del rechazo", async (kind, ms, error) => {
  vi.useFakeTimers();
  fixture.fetch.mockRejectedValueOnce(error).mockResolvedValueOnce(ok("nueva", kind));
  const { client } = mount(kind);
  await act(() => vi.advanceTimersByTimeAsync(ms));
  expect(client.isFetching()).toBe(1);
  const signal = fixture.fetch.mock.calls[0][1]?.signal;
  expect(signal?.aborted).toBe(false);
  fireEvent(window, new Event("pagehide"));
  await act(() => vi.advanceTimersByTimeAsync(150));
  expect(signal?.aborted).toBe(true);
  expect(client.isFetching()).toBe(0);
  expect(fixture.onError).not.toHaveBeenCalled();
  expect(screen.queryByText(/consultar el estado/)).toBeNull();
  fireEvent(window, Object.assign(new Event("pageshow"), { persisted: true }));
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(screen.getByText("Póliza del acuse · nueva")).toBeVisible();
});

it.each([
  [network(), "fallo de red"], [new DOMException("private", "AbortError"), "conexión interrumpida"],
] as const)("sin salida reporta el rechazo real y permite actualizar la lectura previa (%s)", async (error, reason) => {
  fixture.fetch.mockResolvedValueOnce(ok("anterior")).mockRejectedValueOnce(error).mockResolvedValueOnce(ok("nueva"));
  mount();
  expect(await screen.findByText("Póliza del acuse · anterior")).toBeVisible();
  refresh();
  expect(await screen.findByText(/Se muestra la última consulta/)).toBeVisible();
  expect(screen.getByText("Póliza del acuse · anterior")).toBeVisible();
  expect(fixture.fetch).toHaveBeenCalledTimes(2);
  expect(fixture.onError).toHaveBeenCalledTimes(1);
  const [diagnostic] = fixture.onError.mock.calls[0];
  expect(diagnostic.message).toContain(reason);
  expect(diagnostic.message).not.toContain("private");
  expect(diagnostic.cause).toBeUndefined();
  retry();
  expect(await screen.findByText("Póliza del acuse · nueva")).toBeVisible();
  expect(screen.queryByText(/Se muestra la última consulta/)).toBeNull();
});

it.each([401, 403, 409])("un HTTP %i borra la lectura incluso si falla el siguiente intento", async (status) => {
  fixture.fetch.mockResolvedValueOnce(ok("privada")).mockResolvedValueOnce(Response.json({ error: "private" }, { status }))
    .mockRejectedValueOnce(network());
  mount();
  await screen.findByText("Póliza del acuse · privada");
  refresh();
  await screen.findByText(/No pudimos consultar el estado/);
  expect(screen.queryByText("Póliza del acuse · privada")).toBeNull();
  expect(fixture.onError.mock.calls[0][0].message).toContain("HTTP " + status);
  retry();
  await waitFor(() => expect(fixture.onError).toHaveBeenCalledTimes(2));
  expect(screen.queryByText("Póliza del acuse · privada")).toBeNull();
});

it.each([null, { linked: true }, { linked: true, events: [null] }, { linked: true, events: [], draftIssue: {} }])(
  "una respuesta HTTP 200 malformada (%o) no reutiliza la lectura ni rompe la vista", async (invalid) => {
    fixture.fetch.mockResolvedValueOnce(ok("anterior")).mockResolvedValueOnce(Response.json(invalid));
    mount();
    await screen.findByText("Póliza del acuse · anterior");
    refresh();
    await screen.findByText(/No pudimos consultar el estado/);
    expect(screen.queryByText("Póliza del acuse · anterior")).toBeNull();
    expect(fixture.onError.mock.calls[0][0].message).toContain("respuesta inválida");
  },
);

it("no toma una excepción desconocida por un corte de red ni repite la solicitud", async () => {
  fixture.fetch.mockRejectedValueOnce(new Error("private"));
  mount();
  await screen.findByText(/No pudimos consultar el estado/);
  expect(fixture.onError.mock.calls[0][0]).toMatchObject({ transient: false });
  expect(fixture.fetch).toHaveBeenCalledTimes(1);
});

it("un 503 conserva el borrador sólo en la sesión y la membresía originales", async () => {
  fixture.fetch.mockResolvedValueOnce(Response.json({ linked: true, events: [], draftIssue: "Revisar fecha" }))
    .mockResolvedValueOnce(Response.json({}, { status: 503 })).mockResolvedValueOnce(ok("nueva"))
    .mockResolvedValueOnce(ok("otra"));
  const { client, update } = mount();
  await screen.findByText(/Revisar fecha/);
  await act(() => client.refetchQueries());
  await screen.findByText(/Se muestra la última consulta/);
  expect(screen.getByText(/Revisar fecha/)).toBeVisible();
  await act(async () => { resetSessionCaches(); });
  expect(screen.queryByText(/Revisar fecha/)).toBeNull();
  await screen.findByText("Póliza del acuse · nueva");
  fixture.userId = "u2";
  update();
  expect(screen.queryByText("Póliza del acuse · nueva")).toBeNull();
  await screen.findByText("Póliza del acuse · otra");
  fixture.orgRole = "viewer";
  update();
  expect(screen.queryByText("Póliza del acuse · otra")).toBeNull();
});

it("una escritura conserva el mensaje y jamás se reintenta al regresar", async () => {
  fixture.fetch.mockResolvedValueOnce(Response.json({ error: "LC_NOT_CONNECTED" }, { status: 409 }));
  await expect(bridge(fixture.org, "sync")).rejects.toThrow(/vinculación dejó de estar activa/);
  fireEvent(window, Object.assign(new Event("pageshow"), { persisted: true }));
  expect(fixture.fetch).toHaveBeenCalledTimes(1);
  expect(fixture.fetch.mock.calls[0][1]?.signal).toBeUndefined();
});
