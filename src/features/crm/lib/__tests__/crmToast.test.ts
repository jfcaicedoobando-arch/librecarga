// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  notifyError: vi.fn(),
  notifyWarning: vi.fn(),
  notifySuccess: vi.fn(),
  notifyInfo: vi.fn(),
}));

vi.mock("@/lib/ui/appFeedback", () => ({
  notifyError: mocks.notifyError,
  notifyWarning: mocks.notifyWarning,
  notifySuccess: mocks.notifySuccess,
  notifyInfo: mocks.notifyInfo,
}));

import { getErrorMessage } from "@/lib/errors";
import { crmToast } from "../crmToast";

describe("crmToast.error", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("traduce errores no esperados con getErrorMessage y llama notifyError", () => {
    const err = {
      message: "LC_CONCEPTO_DUPLICADO: Ya existe un concepto con ese nombre",
    };

    crmToast.error("No se pudo guardar", err);

    expect(mocks.notifyWarning).not.toHaveBeenCalled();
    expect(mocks.notifyError).toHaveBeenCalledTimes(1);
    expect(mocks.notifyError).toHaveBeenCalledWith(undefined, {
      title: "No se pudo guardar",
      description: getErrorMessage(err),
      error: err,
      method: "CRM_TOAST",
    });
    expect(mocks.notifyError.mock.calls[0][1].description).toBe(
      "Ya existe un concepto con ese nombre",
    );
  });

  it("omite description cuando no se pasa error", () => {
    crmToast.error("Error genérico");

    expect(mocks.notifyWarning).not.toHaveBeenCalled();
    expect(mocks.notifyError).toHaveBeenCalledWith(undefined, {
      title: "Error genérico",
      description: undefined,
      error: undefined,
      method: "CRM_TOAST",
    });
  });

  it("degrada a notifyWarning con descripción traducida cuando isExpectedTelemetryError es true", () => {
    const err = new Error("LC_CONFLICTO_CONCURRENCIA: Otro usuario modificó este registro");

    crmToast.error("No se pudo actualizar", err);

    expect(mocks.notifyError).not.toHaveBeenCalled();
    expect(mocks.notifyWarning).toHaveBeenCalledTimes(1);
    expect(mocks.notifyWarning).toHaveBeenCalledWith(undefined, {
      title: "No se pudo actualizar",
      description: getErrorMessage(err),
      method: "CRM_TOAST",
    });
    expect(mocks.notifyWarning.mock.calls[0][1].description).not.toContain(
      "LC_CONFLICTO_CONCURRENCIA",
    );
  });

  it("degrada a notifyWarning para errores marcados con expected: true", () => {
    const err = Object.assign(new Error("El cliente ya tiene una oportunidad abierta"), {
      expected: true,
    });

    crmToast.error("Validación de negocio", err);

    expect(mocks.notifyError).not.toHaveBeenCalled();
    expect(mocks.notifyWarning).toHaveBeenCalledWith(undefined, {
      title: "Validación de negocio",
      description: "El cliente ya tiene una oportunidad abierta",
      method: "CRM_TOAST",
    });
  });
});
