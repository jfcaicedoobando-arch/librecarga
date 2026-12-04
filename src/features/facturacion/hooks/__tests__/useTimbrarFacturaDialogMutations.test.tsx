import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const actualizarDatosMock = vi.hoisted(() => vi.fn());
const guardarDefaultsMock = vi.hoisted(() => vi.fn());
const enviarCfdiMock = vi.hoisted(() => vi.fn());
const notifyErrorMock = vi.hoisted(() => vi.fn());
const notifySuccessMock = vi.hoisted(() => vi.fn());
const warnMock = vi.hoisted(() => vi.fn());

vi.mock("@/features/facturacion/services", () => ({
  actualizarDatosTimbradoFactura: (...args: unknown[]) => actualizarDatosMock(...args),
  guardarDefaultsTimbradoCliente: (...args: unknown[]) => guardarDefaultsMock(...args),
}));

vi.mock("@/features/facturacion/services/enviarCfdiEmail", () => ({
  enviarCfdiFactura: (...args: unknown[]) => enviarCfdiMock(...args),
}));

vi.mock("@/lib/ui/appFeedback", () => ({
  notifyError: (...args: unknown[]) => notifyErrorMock(...args),
  notifySuccess: (...args: unknown[]) => notifySuccessMock(...args),
}));

vi.mock("@/lib/observability/logger", () => ({
  logger: { warn: (...args: unknown[]) => warnMock(...args) },
}));

import { useTimbrarFacturaDialogMutations } from "@/features/facturacion/hooks/useTimbrarFacturaDialogMutations";
import { queryKeys } from "@/lib/query";
import type { TimbradoScope } from "@/features/facturacion/hooks/useTimbradoScope";

function makeScope(current = true): TimbradoScope {
  return {
    organizationId: "org-1",
    authScope: {
      isCurrent: () => current,
      assertCurrent: () => {
        if (!current) throw new Error("sesión expirada");
      },
    },
  } as unknown as TimbradoScope;
}

function makeWrapper(qc: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

describe("useTimbrarFacturaDialogMutations", () => {
  beforeEach(() => {
    actualizarDatosMock.mockReset();
    guardarDefaultsMock.mockReset();
    enviarCfdiMock.mockReset();
    notifyErrorMock.mockReset();
    notifySuccessMock.mockReset();
    warnMock.mockReset();
  });

  it("useTimbrarFacturaDialogMutations.actualizarDatos guarda con borrador=true y notifica error sólo si authScope sigue vigente", async () => {
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const { result } = renderHook(() => useTimbrarFacturaDialogMutations(), { wrapper: makeWrapper(qc) });

    actualizarDatosMock.mockResolvedValueOnce({ ok: true });
    await act(async () => {
      await result.current.actualizarDatos.mutateAsync({
        scope: makeScope(true),
        facturaId: "fac-1",
        uso_cfdi: "G03",
        forma_pago: "03",
        metodo_pago: "PUE",
      });
    });
    expect(actualizarDatosMock).toHaveBeenCalledWith(
      "fac-1",
      { uso_cfdi: "G03", forma_pago: "03", metodo_pago: "PUE" },
      undefined,
      expect.objectContaining({ borrador: true }),
    );

    actualizarDatosMock.mockRejectedValueOnce(new Error("RLS denegado"));
    await act(async () => {
      await expect(
        result.current.actualizarDatos.mutateAsync({
          scope: makeScope(true),
          facturaId: "fac-1",
          uso_cfdi: "G03",
          forma_pago: "03",
          metodo_pago: "PUE",
        }),
      ).rejects.toThrow("RLS denegado");
    });
    expect(notifyErrorMock).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ method: "FACTURACION_GUARDAR_DATOS_TIMBRADO" }),
    );

    // Con scope vencido no notifica error
    notifyErrorMock.mockReset();
    actualizarDatosMock.mockRejectedValueOnce(new Error("stale"));
    await act(async () => {
      await expect(
        result.current.actualizarDatos.mutateAsync({
          scope: makeScope(false),
          facturaId: "fac-1",
          uso_cfdi: "G03",
          forma_pago: "03",
          metodo_pago: "PUE",
        }),
      ).rejects.toThrow("stale");
    });
    expect(notifyErrorMock).not.toHaveBeenCalled();
  });

  it("useTimbrarFacturaDialogMutations.guardarDefaults actualiza caché fiscal, invalida queries y loggea warning best-effort en error", async () => {
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const fiscalKey = queryKeys.facturacion.clienteFiscal("cli-9");
    qc.setQueryData(fiscalKey, { id: "cli-9", uso_cfdi_default: "G01" });
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    const { result } = renderHook(() => useTimbrarFacturaDialogMutations(), { wrapper: makeWrapper(qc) });

    guardarDefaultsMock.mockResolvedValueOnce(undefined);
    await act(async () => {
      await result.current.guardarDefaults.mutateAsync({
        scope: makeScope(true),
        clienteId: "cli-9",
        uso_cfdi_default: "G03",
        forma_pago_default: "03",
        metodo_pago_default: "PUE",
      });
    });

    expect(qc.getQueryData(fiscalKey)).toEqual({ id: "cli-9", uso_cfdi_default: "G03" });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: fiscalKey });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.facturacion.clienteDefaults("cli-9") });

    guardarDefaultsMock.mockRejectedValueOnce(new Error("timeout"));
    await act(async () => {
      await expect(
        result.current.guardarDefaults.mutateAsync({
          scope: makeScope(true),
          clienteId: "cli-9",
          forma_pago_default: "03",
          metodo_pago_default: "PUE",
        }),
      ).rejects.toThrow("timeout");
    });
    expect(warnMock).toHaveBeenCalledWith("timbrado", "no se guardaron los defaults del cliente:", expect.any(Error));
  });

  it("useTimbrarFacturaDialogMutations.enviarCfdi valida authScope, notifica éxito y maneja error", async () => {
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const { result } = renderHook(() => useTimbrarFacturaDialogMutations(), { wrapper: makeWrapper(qc) });

    enviarCfdiMock.mockResolvedValueOnce({ enviado_a: "cliente@acme.mx" });
    await act(async () => {
      await result.current.enviarCfdi.mutateAsync({
        facturaId: "fac-7",
        email: "cliente@acme.mx",
        scope: makeScope(true),
      });
    });
    expect(notifySuccessMock).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ title: "CFDI enviado", description: "Enviado a cliente@acme.mx." }),
    );

    // Scope expirado aborta antes de llamar al servicio
    await act(async () => {
      await expect(
        result.current.enviarCfdi.mutateAsync({
          facturaId: "fac-7",
          email: "cliente@acme.mx",
          scope: makeScope(false),
        }),
      ).rejects.toThrow("sesión expirada");
    });
    expect(enviarCfdiMock).toHaveBeenCalledTimes(1);

    // Error con scope vigente notifica
    enviarCfdiMock.mockRejectedValueOnce(new Error("SMTP rechazado"));
    await act(async () => {
      await expect(
        result.current.enviarCfdi.mutateAsync({
          facturaId: "fac-7",
          email: "cliente@acme.mx",
          scope: makeScope(true),
        }),
      ).rejects.toThrow("SMTP rechazado");
    });
    expect(notifyErrorMock).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ method: "FACTURACION_ENVIAR_EMAIL_TRAS_TIMBRADO" }),
    );
  });
});
