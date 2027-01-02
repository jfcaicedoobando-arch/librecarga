import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { Linea } from "../../domain/evidencia";
import { ConciliarApuntesExtracto } from "../ConciliarApuntesExtracto";

const mock = vi.hoisted(() => ({
  rpc: vi.fn(), notify: vi.fn(),
  sesion: { role: "contador", assertCurrent: vi.fn(), isCurrent: vi.fn(() => true) },
}));
vi.mock("@/lib/auth/authOperationScope", () => ({ captureAuthDataScope: () => mock.sesion }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mock.rpc } }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifySuccess: mock.notify }));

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
