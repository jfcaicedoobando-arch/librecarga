import { createRef } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { revisaBanco, documentaInvoice } from "@/lib/conciliacion2027";
import { recibir } from "../../services/evidencia";
import { EvidenciaCuenta } from "../BandejaEvidencia";
import { ConciliacionToolbar } from "../../routes/_sections/ConciliacionToolbar";

vi.mock("@/lib/ui/appFeedback", () => ({ notifyError: vi.fn() }));
import { notifyError } from "@/lib/ui/appFeedback";
const { rpc } = vi.hoisted(() => {
  vi.stubEnv("VITE_CONCILIACION_2027", "true");
  vi.stubEnv("VITE_SUPABASE_URL", "http://127.0.0.1:58431");
  return { rpc: vi.fn() };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
const base = { fecha: "2027-01-20", concepto: "Remesa", referencia: "REF-27", importe: -40 };
const linea = { ...base, id: "linea", saldo: null, archivo: "mov.csv", ocurrencia: 1, revision: null, vinculos: [] };
const movimiento = { ...base, id: "pago", aplicado: 0, version: "2" };
const datos = { moneda: "USD", cierre: null, filas: [linea], movimientos: [movimiento] };
const mostrar = (permiso = true) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <EvidenciaCuenta cuenta="banco" permiso={permiso} recibido={{ cuenta: "banco", mes: "2027-01", revision: 1 }} />
    </QueryClientProvider>,
  );
};
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-02-25T18:00:00Z"));
  rpc.mockReset().mockImplementation((_fn, p) => {
    if (p.p_accion === "recibir") return { data: { nuevas: 1, repetidas: 0 } };
    if (p.p_accion === "original") return { data: "QUJD" };
    return { data: p.p_accion === "revisar" ? datos : { ok: true } };
  });
});
afterEach(() => vi.useRealTimers());
const click = (label: RegExp) => fireEvent.click(screen.getByRole("button", { name: label }));
const detalle = async () => fireEvent.click(await screen.findByRole("button", { name: /^Detalle del / }));

it("no concede el expediente por ser administrador global, tesorero o auxiliar", () => {
  for (const role of ["admin_org", "admin", "contador"] as const) {
    expect(documentaInvoice(role)).toBe(true);
    expect(revisaBanco(role)).toBe(true);
  }
  expect(revisaBanco("tesorero")).toBe(true);
  expect(documentaInvoice("tesorero")).toBe(false);
  for (const role of ["super_admin", "auxiliar_contable", "gerente_visor", "broker", null] as const) {
    expect(revisaBanco(role)).toBe(false);
    expect(documentaInvoice(role)).toBe(false);
  }
  mostrar(false);
  expect(rpc).not.toHaveBeenCalled();
});
it("conserva captura manual y separa la importación del piloto", () => {
  const toolbar = (permiso: boolean) => (
    <ConciliacionToolbar
      cuentas={[{ id: "banco", banco: "BBVA", alias: "Caja", moneda: "USD" }]}
      cuentaId="banco"
      onCuentaChange={vi.fn()}
      filtro={{ estado: "Pendiente", onEstadoChange: vi.fn() }}
      pendientesCount={2}
      isAutoConciliando={false}
      onConciliarExactos={vi.fn()}
      onAbrirManual={vi.fn()}
      fileRef={createRef<HTMLInputElement>()}
      onFile={vi.fn()}
      importando={false}
      permisos={{ capturar: true, revisar: permiso }}
    />
  );
  const vista = render(toolbar(false));
  expect(screen.queryByText(/Importar XLSX/)).toBeNull();
  expect(screen.getByText("Movimiento manual")).toBeVisible();
  vista.rerender(toolbar(true));
  expect(screen.getByText(/Importar XLSX/)).toBeVisible();
  expect(screen.queryByText(/Conciliar coincidencias únicas/)).toBeNull();
});
it("avisa si se pierde autorización al descargar o confirmar", async () => {
  mostrar();
  await detalle();
  rpc.mockRejectedValueOnce(new Error("LC_BANCO_PERMISO"));
  click(/Descargar original/);
  await waitFor(() => expect(notifyError).toHaveBeenCalledWith(undefined, expect.objectContaining({
    title: "No se pudo descargar el original bancario",
  })));
  click(/Seleccionar exactas/);
  rpc.mockRejectedValueOnce(new Error("LC_BANCO_PERMISO"));
  click(/Confirmar selección/);
  await waitFor(() => expect(notifyError).toHaveBeenCalledWith(undefined, expect.objectContaining({
    title: "No se pudo guardar la revisión bancaria",
  })));
  expect(screen.queryByText("Cruce bancario confirmado.")).toBeNull();
});
it("prepara, filtra y confirma un lote sin escritura durante la selección", async () => {
  mostrar();
  fireEvent.click(await screen.findByLabelText("Incluir REF-27"));
  expect(screen.getByLabelText("Incluir REF-27")).toBeChecked();
  fireEvent.click(screen.getByLabelText("Incluir REF-27"));
  expect(screen.getByLabelText("Incluir REF-27")).not.toBeChecked();
  fireEvent.change(screen.getByLabelText("Estado"), { target: { value: "Propuesta" } });
  click(/Seleccionar exactas/);
  expect(rpc).toHaveBeenCalledTimes(1);
  click(/Confirmar selección/);
  await screen.findByText("Cruce bancario confirmado.");
  expect(rpc).toHaveBeenCalledWith(
    "banco_operar",
    expect.objectContaining({
      p_accion: "confirmar",
      p_datos: expect.objectContaining({
        partidas: [expect.objectContaining({ movimiento: "pago", importe: 40 })],
      }),
    }),
  );
  fireEvent.change(screen.getByLabelText("Periodo"), { target: { value: "02/2027" } });
  await waitFor(() =>
    expect(rpc).toHaveBeenLastCalledWith(
      "banco_operar",
      expect.objectContaining({ p_datos: { inicio: "2027-02-01", fin: "2027-02-28" } }),
    ),
  );
});
it("clasifica y guarda una aclaración sin confundir soporte con deducibilidad", async () => {
  mostrar();
  await detalle();
  fireEvent.keyDown(screen.getByLabelText("Naturaleza"), { key: "ArrowDown" });
  fireEvent.keyDown(await screen.findByRole("option", { name: "Costo" }), { key: "Enter" });
  fireEvent.keyDown(screen.getByLabelText("Soporte"), { key: "ArrowDown" });
  fireEvent.keyDown(await screen.findByRole("option", { name: "Invoice extranjera" }), { key: "Enter" });
  fireEvent.click(screen.getByLabelText("En aclaración"));
  fireEvent.change(screen.getByLabelText(/Justificación/), { target: { value: "Orden" } });
  click(/Guardar aclaración/);
  await screen.findByText("Clasificación guardada.");
  expect(rpc.mock.calls[1][1].p_datos).toMatchObject({
    aclaracion: true,
    naturaleza: "Costo",
    soporte: "Invoice extranjera",
  });
});
it("distribuye y exige motivo, saldo disponible y sentido", async () => {
  mostrar();
  await detalle();
  const historica = screen.getByLabelText(/Operación histórica para cotejar/);
  fireEvent.click(historica);
  expect(screen.getByText(/Guarda la evidencia y coteja/)).toBeVisible();
  fireEvent.click(historica);
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "15" } });
  click(/Ir a la justificación/);
  expect(screen.getByLabelText(/Justificación/)).toHaveFocus();
  fireEvent.change(screen.getByLabelText(/Justificación/), { target: { value: "Soporte SWIFT" } });
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "41" } });
  expect(screen.getByText("El importe excede el saldo disponible")).toBeDisabled();
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "15" } });
  click(/Confirmar distribución parcial de USD 15\.00/);
  await screen.findByText("Cruce bancario confirmado.");
  expect(rpc.mock.calls[1][1].p_datos).toMatchObject({ modo: "remesa", partidas: [{ importe: 15 }] });
});
it("evita la reversión parcial de depósitos con expediente histórico", async () => {
  const vinculo = { id: "a", movimiento: "m", importe: 40, motivo: "Cobro ERP", historicoERP: true };
  rpc.mockResolvedValueOnce({ data: { ...datos, filas: [{ ...linea, importe: 40, vinculos: [vinculo] }] } });
  mostrar();
  await detalle();
  expect(screen.getByText(/Depósito con expediente · Requiere revisión integral/)).toBeVisible();
  expect(screen.queryByRole("button", { name: /Revertir vínculo/ })).toBeNull();
});

it("revierte sólo el vínculo elegido", async () => {
  rpc.mockResolvedValueOnce({
    data: {
      ...datos,
      filas: [{ ...linea, vinculos: [{ id: "a", movimiento: "pago", importe: 10, motivo: "Orden" }] }],
    },
  });
  mostrar();
  await detalle();
  fireEvent.change(screen.getByLabelText(/Justificación/), { target: { value: "Clasificación independiente" } });
  click(/Revertir vínculo/);
  expect(screen.getByLabelText("Motivo de la reversión")).toHaveValue("");
  expect(screen.getByRole("button", { name: "Confirmar reversión" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Motivo de la reversión"), { target: { value: " Orden " } });
  expect(screen.getByRole("button", { name: "Confirmar reversión" })).toBeDisabled();
  click(/Cancelar/); click(/Descartar/);
  expect(rpc).toHaveBeenCalledTimes(1);
  click(/Revertir vínculo/);
  fireEvent.change(screen.getByLabelText("Motivo de la reversión"), { target: { value: "Folio duplicado" } });
  click(/Confirmar reversión/);
  await screen.findByText("Vínculo revertido.");
  expect(rpc.mock.calls[1][1].p_datos.partidas).toEqual([{ vinculo: "a", motivo: "Folio duplicado" }]);
});
it("recibe los bytes y descarga el original verificado por cuenta", async () => {
  const file = new File(["ABC"], "mov.csv", { type: "text/csv" });
  await recibir("banco", "USD", file, [{ ...base, hash_dedupe: "a", saldo: 0, cargo: 40, abono: 0 }]);
  expect(rpc.mock.calls[0][1].p_datos.original).toBe("QUJD");
  await expect(recibir("banco", "USD", undefined, [])).rejects.toThrow();
  await expect(recibir("banco", "USD", new File(["1"], "m.pdf"), [])).rejects.toThrow();
  const spy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const link = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:local");
  mostrar();
  await detalle();
  click(/Descargar original/);
  await waitFor(() => expect(spy).toHaveBeenCalled());
  expect(link.mock.calls[0][0]).toBeInstanceOf(Blob);
  spy.mockRestore();
  link.mockRestore();
});
