import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { Linea } from "../../domain/evidencia";
import { ConciliarApuntesExtracto } from "../ConciliarApuntesExtracto";

const mock = vi.hoisted(() => ({
  rpc: vi.fn(), notify: vi.fn(), aviso: vi.fn(),
  sesion: { role: "contador", assertCurrent: vi.fn(), isCurrent: vi.fn(() => true) },
}));
vi.mock("@/lib/auth/authOperationScope", () => ({ captureAuthDataScope: () => mock.sesion }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mock.rpc } }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifySuccess: mock.notify, notifyError: mock.aviso }));

beforeEach(() => { mock.rpc.mockReset(); mock.aviso.mockClear(); });

it("previsualiza la compensación de MXN 0.01 y conserva el apunte existente al decidir", async () => {
  const cuenta = crypto.randomUUID();
  const l: Linea = { id: crypto.randomUUID(), fecha: "2026-12-16", statementId: crypto.randomUUID(), version: 3,
    referencia: "COMP SPEI", concepto: "Compensación por retraso", importe: 0.01, archivo: "estado.pdf",
    saldo: null, ocurrencia: 1, revision: null, vinculos: [] };
  const movimiento = crypto.randomUUID();
  const motivo = "Compensación bancaria cotejada con el estado de cuenta.";
  const version = "a".repeat(64);
  mock.rpc
    .mockResolvedValueOnce({ data: { accion: "apuntes_extracto", version, estado: "disponible",
      cuenta, fecha: l.fecha, moneda: "MXN", motivo, saldo: 100, saldoFinal: 100, neto: 0.01,
      partidas: [{ linea: l.id, fecha: l.fecha, importe: 0.01, naturaleza: "Otro", movimiento,
        aplicacion: null, pendiente: 0.01, referencia: l.referencia, concepto: l.concepto }] } })
    .mockResolvedValueOnce({ data: { vinculos: [{ id: crypto.randomUUID(), linea: l.id, movimiento, importe: 0.01, pendiente: 0 }] } });

  const cache = new QueryClient();
  render(<QueryClientProvider client={cache}>
    <ConciliarApuntesExtracto cuenta={cuenta} linea={l} naturaleza="Otro" motivo={motivo}
      datos={{ moneda: "MXN", cierre: null, filas: [l], movimientos: [] }} />
  </QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Revisar apunte y vínculo" }));
  expect(await screen.findByText("Otro · Apunte existente")).toBeVisible();
  expect(screen.getByText("Pendiente de vincular · MXN 0.01")).toBeVisible();
  const confirmar = screen.getByRole("button", { name: "Confirmar apunte y vínculo" });
  expect(confirmar).toBeDisabled();
  fireEvent.click(screen.getByLabelText("Verifiqué las referencias, los importes y los saldos."));
  fireEvent.click(confirmar);
  expect(await screen.findByText("Vinculado al extracto · pendiente cero")).toBeVisible();
  const pedido = { linea: l.id, statementId: l.statementId, version: 3, naturaleza: "Otro", motivo };
  expect(mock.rpc).toHaveBeenNthCalledWith(1, "banco_operar", {
    p_cuenta: cuenta, p_accion: "previsualizar_apuntes_extracto", p_datos: pedido,
  });
  expect(mock.rpc).toHaveBeenNthCalledWith(2, "banco_operar", {
    p_cuenta: cuenta, p_accion: "conciliar_apuntes_extracto",
    p_datos: { ...pedido, revision: version, revisionConfirmada: true },
  });
  expect(mock.rpc).toHaveBeenCalledTimes(2);
});

it("selecciona el cargo de la devolución y consulta el resultado si se pierde el acuse", async () => {
  const cuenta = crypto.randomUUID();
  const abono: Linea = { id: crypto.randomUUID(), fecha: "2026-12-29", statementId: crypto.randomUUID(), version: 3,
    referencia: "2740479.0173.01", concepto: "DEV. TRANS. INT. EMITIDA 2716026.01", importe: 329.84,
    archivo: "estado.pdf", saldo: null, ocurrencia: 1, revision: null, vinculos: [] };
  const cargo = { ...abono, id: crypto.randomUUID(), fecha: "2026-12-28", referencia: "2716026.0177.01",
    concepto: "ORDEN DE PAGO EXTRANJERO", importe: -329.84 };
  const mismoImporteOtroExtracto = { ...cargo, id: crypto.randomUUID(), statementId: crypto.randomUUID(), referencia: "OTRO PDF" };
  const motivo = "Devolución íntegra de una salida previa en el mismo extracto.";
  const version = "a".repeat(64);
  const partidas = [cargo, abono].map(p => ({
    linea: p.id, fecha: p.fecha, naturaleza: p.importe < 0 ? "Otro" : "Reintegro",
    importe: p.importe, pendiente: 329.84, referencia: p.referencia, movimiento: null, aplicacion: null,
  }));
  const previa = { accion: "apuntes_extracto", cuenta, version, estado: "disponible", fecha: abono.fecha,
    moneda: "USD", motivo, saldo: 1000, saldoFinal: 1000, neto: 0, partidas };
  mock.rpc.mockRejectedValueOnce(new Error("Consulta interrumpida"))
    .mockResolvedValueOnce({ data: previa })
    .mockRejectedValueOnce(new Error("Respuesta interrumpida"))
    .mockResolvedValueOnce({ data: { ...previa, estado: "completo", version: "b".repeat(64),
      partidas: partidas.map(p => ({ ...p, pendiente: 0, movimiento: crypto.randomUUID(), aplicacion: crypto.randomUUID() })) } });

  render(<QueryClientProvider client={new QueryClient()}>
    <ConciliarApuntesExtracto cuenta={cuenta} linea={abono} naturaleza="Reintegro" motivo={motivo}
      datos={{ moneda: "USD", cierre: null, filas: [abono, cargo, mismoImporteOtroExtracto], movimientos: [] }} />
  </QueryClientProvider>);
  fireEvent.keyDown(screen.getByLabelText("Cargo original de esta devolución"), { key: "ArrowDown" });
  const opcion = await screen.findByRole("option", { name: /2716026\.0177\.01/ });
  expect(screen.queryByRole("option", { name: /OTRO PDF/ })).toBeNull();
  fireEvent.keyDown(opcion, { key: "Enter" });
  fireEvent.click(screen.getByRole("button", { name: "Revisar apunte y vínculo" }));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(mock.aviso).toHaveBeenLastCalledWith(undefined, expect.objectContaining({ title: "No se pudo revisar el apunte" }));
  fireEvent.click(screen.getByRole("button", { name: "Revisar apunte y vínculo" }));
  expect(await screen.findByText("Neto de las dos líneas · USD 0.00")).toBeVisible();
  expect(mock.rpc).toHaveBeenLastCalledWith("banco_operar", expect.objectContaining({
    p_accion: "previsualizar_apuntes_extracto", p_datos: expect.objectContaining({ linea: abono.id, contraparte: cargo.id }),
  }));
  fireEvent.click(screen.getByRole("checkbox", { name: /Verifiqué las referencias/ }));
  fireEvent.click(screen.getByRole("button", { name: "Confirmar apunte y vínculo" }));
  fireEvent.click(await screen.findByRole("button", { name: "Comprobar estado de la conciliación" }));
  expect(mock.aviso).toHaveBeenLastCalledWith(undefined, expect.objectContaining({ title: "Comprueba el estado de la conciliación" }));
  expect(await screen.findByText("Vinculado al extracto · pendiente cero")).toBeVisible();
  expect(mock.rpc.mock.calls.map(([, args]) => args.p_accion)).toEqual([
    "previsualizar_apuntes_extracto", "previsualizar_apuntes_extracto",
    "conciliar_apuntes_extracto", "previsualizar_apuntes_extracto",
  ]);
});
