import { describe, it, expect } from "vitest";
import { AprobacionFacturaError, mapApiError } from "@/features/cxp/services/aprobacionFactura.errores";

describe("aprobacionFactura.errores", () => {
  it.each([
    [{ code: "PT409" }, "LC_CONFLICTO_CONCURRENCIA"],
    [{ code: "40001" }, "LC_CONFLICTO_CONCURRENCIA"],
    [{ message: "Error LC_CONFLICTO_CONCURRENCIA en factura" }, "LC_CONFLICTO_CONCURRENCIA"],
    [{ code: "PGRST301" }, "SESSION_EXPIRED"],
    [{ message: "JWT expired" }, "SESSION_EXPIRED"],
    [{ code: "42501" }, "FORBIDDEN"],
    [{ message: "not authorized to approve" }, "FORBIDDEN"],
    [{ code: "PGRST116" }, "NOT_FOUND"],
    [{ message: "LC_CXP_SIN_CONCEPTOS" }, "LC_CXP_SIN_CONCEPTOS"],
    [{ message: "LC_CXP_DESCUADRE" }, "LC_CXP_DESCUADRE"],
    [{ message: "LC_CXP_EMBARQUE_CANCELADO" }, "LC_CXP_EMBARQUE_CANCELADO"],
    [{ message: "LC_CXP_EMBARQUE_ORG_MISMATCH" }, "LC_CXP_EMBARQUE_ORG_MISMATCH"],
    [{ message: "LC_CXP_EMBARQUE_NO_EXISTE" }, "LC_CXP_EMBARQUE_NO_EXISTE"],
    [{ message: "LC_SOD_VIOLATION: autor no puede aprobar" }, "LC_SOD_VIOLATION"],
    [{ message: "LC_CXP_RECHAZO_CON_PAGOS" }, "LC_CXP_RECHAZO_CON_PAGOS"],
    [{ message: "LC_CXP_UUID_NO_VERIFICADO" }, "LC_CXP_UUID_NO_VERIFICADO"],
    [{ message: "LC_CXP_SIN_RESPALDO_MONTO" }, "LC_CXP_SIN_RESPALDO_MONTO"],
    [{ message: "LC_CXP_SIN_RESPALDO" }, "LC_CXP_SIN_RESPALDO"],
    [{ message: "already_approved" }, "INVALID_STATE"],
    [{ message: "Failed to fetch" }, "NETWORK"],
  ])("mapApiError clasifica %o como %s", (input, expectedCode) => {
    const err = mapApiError(input);
    expect(err).toBeInstanceOf(AprobacionFacturaError);
    expect(err.name).toBe("AprobacionFacturaError");
    expect(err.code).toBe(expectedCode);
    expect(err.message.length).toBeGreaterThan(10);
  });

  it("mapApiError devuelve UNKNOWN conservando el mensaje original o el fallback genérico", () => {
    const withMsg = mapApiError({ message: "Detalle SQL inesperado" });
    expect(withMsg.code).toBe("UNKNOWN");
    expect(withMsg.message).toBe("Detalle SQL inesperado");

    const empty = mapApiError({});
    expect(empty.code).toBe("UNKNOWN");
    expect(empty.message).toBe("Ocurrió un error inesperado al procesar la factura.");
  });
});
