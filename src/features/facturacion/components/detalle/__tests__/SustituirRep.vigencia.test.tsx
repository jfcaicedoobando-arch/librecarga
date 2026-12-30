import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { VistaRep } from "../../../services/sustitucionRep";
import { SustituirRep } from "../SustituirRep";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
vi.mock("@/features/tesoreria", () => ({ CobroEnTesoreria: () => null }));

const original = "ABCDEF12-3456-4567-89AB-000000000001";
const sustituto = "ABCDEF12-3456-4567-89AB-000000000002";
const sat = { original: original.toLowerCase(), fuente: "SAT", estado: "Vigente", cancelabilidad: "Cancelable sin aceptación",
  estatusCancelacion: null, consultadoEl: "2026-12-29T18:03:00Z" } as const;
const vista: VistaRep = { original, sustituto: null, factura: "factura", revision: "r1", vigenciaSat: sat,
  fecha: "2026-08-20", parcialidad: 1, moneda: "USD", divisa: "USD", recibido: 452.4, aplicado: 452.4,
  saldo: 0, equivalencia: 1, anterior: 452.4, fase: "preparada" };
function abrir(propuestaMcp?: string) {
  const qc = new QueryClient();
  const invalidar = vi.spyOn(qc, "invalidateQueries");
  render(<QueryClientProvider client={qc}>
    <SustituirRep id="cobro" uuid={original} folio="P22" cerrar={vi.fn()} propuestaMcp={propuestaMcp} />
  </QueryClientProvider>);
  return invalidar;
}
beforeEach(() => { invoke.mockReset(); });

it("muestra la consulta del original en hora CDMX y refresca sólo la vista MCP sin conservar la autorización", async () => {
  invoke.mockResolvedValueOnce({ data: vista }).mockResolvedValueOnce({ data: { ...vista,
    vigenciaSat: { ...sat, cancelabilidad: "Cancelable con aceptación", estatusCancelacion: "Solicitud rechazada" } } });
  const invalidar = abrir("solicitud");
  expect(await screen.findByText("REP original ante el SAT · Vigente")).toBeVisible();
  expect(screen.getByText("Cancelable sin aceptación")).toBeVisible();
  expect(screen.getByText(/29.12.2026.*12:03.*CDMX/)).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox"));
  expect(screen.getByText("Timbrar sustituto")).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Consultar SAT" }));
  expect(await screen.findByText("Cancelable con aceptación")).toBeVisible();
  expect(screen.getByText("Cancelación · Solicitud rechazada")).toBeVisible();
  expect(screen.getByRole("checkbox")).not.toBeChecked();
  expect(screen.getByText("Timbrar sustituto")).toBeDisabled();
  expect(invalidar).not.toHaveBeenCalled();
  const lectura = { pago_id: "cobro", original, propuestaMcp: "solicitud", sustitucion: "vista" };
  expect(invoke.mock.calls.map(([, r]) => r.body)).toEqual([lectura, lectura]);
});

it.each([
  { estado: "Cancelado", cancelabilidad: null }, { estado: "No encontrado", cancelabilidad: null },
  { cancelabilidad: "No cancelable" }, { estatusCancelacion: "En proceso" },
])("rechaza el timbrado si hay un conflicto con el SAT %j", async diferencias => {
  invoke.mockResolvedValueOnce({ data: { ...vista, vigenciaSat: { ...sat, ...diferencias } } });
  abrir();
  expect(await screen.findByText(/Sustitución detenida/)).toBeVisible();
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.queryByText("Timbrar sustituto")).toBeNull();
  expect(screen.getByRole("button", { name: "Consultar SAT" })).toBeEnabled();
  expect(invoke).toHaveBeenCalledOnce();
});

it("con vínculo 04 confirmado sólo ofrece el segundo permiso y envía el UUID exacto una vez", async () => {
  const nuevo = sustituto.toLowerCase();
  const emitido = { ...vista, fase: "emitido", sustituto: nuevo, cancelacionPorSustitucion: true,
    vigenciaSat: { ...sat, cancelabilidad: "No cancelable" } };
  invoke.mockResolvedValueOnce({ data: emitido })
    .mockResolvedValueOnce({ data: { ...vista, fase: "cancelando", sustituto: nuevo, vigenciaSat: undefined } });
  abrir("propuesta");
  expect(await screen.findByText("No cancelable")).toBeVisible();
  expect(screen.getByText(/puede mostrar .*clave 04.*motivo 01/)).toBeVisible();
  expect(screen.queryByText("Timbrar sustituto")).toBeNull();
  const enviar = screen.getByRole("button", { name: "Solicitar cancelación del original" });
  expect(enviar).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox", { name: /Verifiqué ambos UUID/ }));
  expect(enviar).toBeEnabled();
  fireEvent.click(enviar);
  expect(await screen.findByText(/cada 30 minutos/)).toBeVisible();
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(invoke.mock.calls.map(([, r]) => r.body)).toEqual([
    { pago_id: "cobro", original, propuestaMcp: "propuesta", sustitucion: "vista" },
    { pago_id: "cobro", original, propuestaMcp: "propuesta", sustitucion: "cancelar", confirmar: true,
      revision: vista.revision, sustituto: nuevo },
  ]);
});

it("una cancelación en proceso impide una segunda solicitud aunque el sustituto ya tenga UUID", async () => {
  invoke.mockResolvedValueOnce({ data: { ...vista, fase: "emitido", sustituto, vigenciaSat: { ...sat, estatusCancelacion: "En proceso" } } });
  abrir();
  expect(await screen.findByText("Cancelación · En proceso")).toBeVisible();
  expect(screen.queryByText("Solicitar cancelación del original")).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.getByText(sustituto)).toBeVisible();
});

it("al cancelar, conserva sólo la fecha de la consulta previa sin atribuirle el estado actual", async () => {
  invoke.mockResolvedValueOnce({ data: { ...vista, fase: "emitido", sustituto } })
    .mockResolvedValueOnce({ data: { ...vista, fase: "cancelando", sustituto, vigenciaSat: undefined } });
  abrir();
  expect(await screen.findByText("Cancelable sin aceptación")).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByText("Solicitar cancelación del original"));
  expect(await screen.findByText(/Consulta anterior al SAT/)).toHaveTextContent(/12:03.*No confirma la cancelación/);
  expect(screen.getByRole("status")).toHaveTextContent(/cada 30 minutos/);
  expect(screen.queryByText(/· Vigente|Cancelable sin aceptación|Sin solicitud confirmada/)).toBeNull();
  expect(screen.getByText(/Vigencia sin confirmar/)).toBeVisible();
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(invoke.mock.calls.map(([, r]) => r.body.sustitucion)).toEqual(["vista", "cancelar"]);
});

it("si la cancelación ya comenzó, conserva la recuperación del acuse", async () => {
  invoke.mockResolvedValueOnce({ data: { ...vista, fase: "cancelando", sustituto,
    vigenciaSat: { ...sat, estado: "Cancelado", cancelabilidad: null } } });
  abrir();
  expect(await screen.findByText("REP original ante el SAT · Cancelado")).toBeVisible();
  expect(screen.getByText(/Falta verificar y archivar el acuse/)).toBeVisible();
  expect(screen.queryByText(/Falta confirmar la cancelación/)).toBeNull();
  expect(screen.queryByText("Consultar SAT")).toBeNull();
  expect(screen.getByText("Actualizar estado")).toBeEnabled();
  expect(screen.queryByRole("checkbox")).toBeNull();
});

it("distingue la última lectura del SAT de una consulta sin datos y actualiza la fecha al recuperar la respuesta", async () => {
  const tramite = { ...vista, fase: "cancelando", sustituto };
  const proceso = { ...sat, estatusCancelacion: "En proceso", cancelabilidad: "No cancelable" };
  invoke.mockResolvedValueOnce({ data: { ...tramite, vigenciaSat: proceso } })
    .mockResolvedValueOnce({ data: { ...tramite, vigenciaSat: undefined } })
    .mockResolvedValueOnce({ data: { ...tramite, vigenciaSat: { ...proceso, consultadoEl: "2026-12-29T18:05:00Z" } } })
    .mockResolvedValueOnce({ data: { ...tramite, vigenciaSat: undefined, fase: "finalizada" } });
  abrir();
  expect(await screen.findByText("Cancelación · En proceso")).toBeVisible();
  expect(screen.getByText(/No cancelable.*Ya hay una solicitud/)).toBeVisible();
  expect(screen.getByText(/cada 30 minutos/)).toBeVisible();
  expect(screen.getByText(/Comparar importes/)).toBeVisible();
  expect(screen.getByText("Cobro − REP original")).not.toBeVisible();
  fireEvent.click(screen.getByText(/Comparar importes/));
  expect(screen.getByText("Cobro − REP original")).toBeVisible();
  fireEvent.click(screen.getByText("Actualizar estado"));
  expect(await screen.findByText(/Consulta anterior al SAT/)).toHaveTextContent(/12:03/);
  expect(screen.getByText(/Vigencia sin confirmar/)).toBeVisible();
  expect(screen.queryByText(/sin fecha de verificación|En proceso|· Vigente/)).toBeNull();
  fireEvent.click(screen.getByText("Actualizar estado"));
  expect(await screen.findByText(/12:05.*CDMX/)).toBeVisible();
  expect(screen.queryByText(/Consulta anterior al SAT/)).toBeNull();
  expect(screen.getByText("Cancelación · En proceso")).toBeVisible();
  expect(screen.queryByRole("checkbox")).toBeNull();
  fireEvent.click(screen.getByText("Actualizar estado"));
  expect(await screen.findByText("Original cancelado · Acuse guardado")).toBeVisible();
  expect(screen.queryByText(/En proceso|sin fecha de verificación|Consulta anterior|cada 30 minutos/)).toBeNull();
  expect(invoke.mock.calls.map(([, r]) => r.body.sustitucion)).toEqual(["vista", "consultar", "consultar", "consultar"]);
});

it("señala un rechazo informado por el SAT sin habilitar el reenvío ni dar por cerrado el trámite", async () => {
  invoke.mockResolvedValueOnce({ data: { ...vista, fase: "cancelando", sustituto,
    vigenciaSat: { ...sat, estatusCancelacion: "Solicitud rechazada" } } });
  abrir();
  expect(await screen.findByText("Cancelación · Solicitud rechazada")).toBeVisible();
  expect(screen.getByText(/Revisa ambos UUID con Contabilidad/)).toBeVisible();
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.getByRole("button", { name: "Actualizar estado" })).toBeEnabled();
});

it.each([{ original: sustituto }, { fuente: "Local" }, { consultadoEl: null }, { consultadoEl: "sin fecha" }])(
  "descarta la vigencia ajena o sin procedencia %j", async cambios => {
    invoke.mockResolvedValueOnce({ data: { ...vista, vigenciaSat: { ...sat, ...cambios } } });
    abrir();
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo validar la consulta del SAT");
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByText(/· Vigente/)).toBeNull();
  });

it("un error de consulta nunca conserva la autorización ni convierte el reintento en una conciliación", async () => {
  invoke.mockResolvedValueOnce({ data: vista }).mockRejectedValueOnce(new Error("Sin conexión"))
    .mockResolvedValueOnce({ data: { ...vista, vigenciaSat: { ...sat, estado: "No verificable", cancelabilidad: null, consultadoEl: null } } });
  abrir();
  fireEvent.click(await screen.findByRole("checkbox"));
  fireEvent.click(screen.getByText("Consultar SAT"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Sin conexión");
  fireEvent.click(screen.getByText("Actualizar estado"));
  await waitFor(() => expect(screen.getByRole("checkbox")).not.toBeChecked());
  expect(screen.getByText(/Verifica la vigencia en el portal/)).toBeVisible();
  expect(screen.queryByText(/· Vigente/)).toBeNull();
  expect(invoke.mock.calls.map(([, r]) => r.body.sustitucion)).toEqual(["vista", "vista", "vista"]);
});

it("diferencia los comprobantes de pruebas de una consulta real", async () => {
  invoke.mockResolvedValueOnce({ data: { ...vista, vigenciaSat: { ...sat, estado: "Pruebas", cancelabilidad: null, consultadoEl: null } } });
  abrir();
  expect(await screen.findByText("REP de pruebas · Sin consulta al SAT")).toBeVisible();
  expect(screen.queryByText("Consultar SAT")).toBeNull();
});
