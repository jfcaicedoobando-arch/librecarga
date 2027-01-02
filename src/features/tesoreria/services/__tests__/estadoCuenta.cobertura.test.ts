import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchEstadoCuentaBancario } from "../estadoCuenta";
import { filasEstadoCuentaExport, resumenEstadoCuenta } from "../estadoCuentaExport";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

const base = {
  cuenta_id: "cuenta", alias: "Operativa", banco: "Banco", moneda: "MXN",
  desde: "2026-10-03", fecha_saldo_inicial: "2026-10-03",
  saldo_inicial: 1000, total_entradas: 50, total_salidas: 20, saldo_final: 1030,
  movimientos_previos_corte: 1,
  movimientos: [{ id: "entrada", fecha: "2026-10-03", abono: 50, cargo: 0, saldo_corrido: 1050 }],
};

describe("Estado de cuenta: cobertura histórica (86)", () => {
  beforeEach(() => rpc.mockReset().mockResolvedValue({ data: [], error: null }));

  it("un movimiento inválido no se presenta como estado de cuenta vacío", async () => {
    rpc.mockResolvedValue({ data: { ...base, movimientos: {} }, error: null });
    await expect(fetchEstadoCuentaBancario("cuenta", "2026-10-03", "2026-10-05")).rejects.toThrow(/formato inválido/);
  });

  it.each([
    { ...base, cobertura_historica: "sin_cobertura", saldo_inicial: null, total_entradas: null, total_salidas: null, saldo_final: null },
    { ...base, saldo_inicial: 1000, total_entradas: 0, total_salidas: 0, saldo_final: 1000 },
  ])("no representa apertura futura ni cero cuando todo el periodo es anterior al arranque", async (data) => {
    rpc.mockResolvedValue({ data, error: null });
    const result = await fetchEstadoCuentaBancario("cuenta", "2026-10-01", "2026-10-02");
    expect(rpc).toHaveBeenCalledWith("estado_cuenta_bancario", {
      p_cuenta_bancaria_id: "cuenta", p_desde: "2026-10-01", p_hasta: "2026-10-02",
    });
    expect(result).toMatchObject({
      cobertura_historica: "sin_cobertura", desde: "2026-10-01", desde_solicitado: "2026-10-01", hasta: "2026-10-02",
      saldo_inicial: null, total_entradas: null, total_salidas: null, saldo_final: null, movimientos: [],
    });
    expect(resumenEstadoCuenta(result)).toMatchObject({
      saldoInicial: "No disponible", saldoFinal: "No disponible", entradas: "No disponible", salidas: "No disponible",
      cobertura: expect.stringContaining("No hay cobertura histórica"),
    });
  });

  it("explica el periodo efectivo al cruzar el arranque y conserva los importes cubiertos", async () => {
    rpc.mockResolvedValueOnce({ data: base, error: null });
    const result = await fetchEstadoCuentaBancario("cuenta", "2026-10-01", "2026-10-05");
    expect(result).toMatchObject({ cobertura_historica: "parcial", desde: "2026-10-03", desde_solicitado: "2026-10-01", saldo_inicial: 1000, total_entradas: 50, total_salidas: 20, saldo_final: 1030 });
    const resumen = resumenEstadoCuenta(result);
    expect(resumen.periodo).toBe("03/10/2026 – 05/10/2026");
    expect(resumen.cobertura).toContain("solicitado comienza el 01/10/2026");
    expect(resumen.cobertura).toContain("únicamente del 03/10/2026 al 05/10/2026");
    expect(resumen.saldoFinal).toBe("MXN 1,030.00");
  });

  it.each(["2026-10-03", "2026-10-04"])("el inicio %s tiene cobertura completa y conserva los ceros conocidos", async (desde) => {
    rpc.mockResolvedValue({ data: { ...base, desde, saldo_inicial: 0, saldo_final: 0, total_entradas: 0, total_salidas: 0, movimientos: [] }, error: null });
    const result = await fetchEstadoCuentaBancario("cuenta", desde, "2026-10-05");
    expect(result).toMatchObject({ cobertura_historica: "completa", desde, saldo_inicial: 0, saldo_final: 0 });
    expect(resumenEstadoCuenta(result)).toMatchObject({ saldoInicial: "MXN 0.00", saldoFinal: "MXN 0.00", cobertura: null });
  });

  it("preserva importes desconocidos aun en una respuesta cubierta", async () => {
    rpc.mockResolvedValueOnce({ data: { ...base, saldo_inicial: null, saldo_final: null }, error: null });
    const result = await fetchEstadoCuentaBancario("cuenta", "2026-10-03", "2026-10-05");
    expect(result.saldo_inicial).toBeNull();
    expect(result.saldo_final).toBeNull();
  });

  it("mantiene un apunte por abono y su saldo corrido al presentar y exportar el REP y el reintegro", async () => {
    const id = "aa000000-0000-4000-8000-000000000001";
    const evergreen = "aa000000-0000-4000-8000-000000000002";
    const movimientos = [
      { id, fecha: "2026-12-07", abono: 63220, cargo: 0, saldo_corrido: 64220 },
      { id: evergreen, fecha: "2026-12-08", abono: 63000, cargo: 0, saldo_corrido: 127220 },
    ];
    rpc.mockResolvedValueOnce({ data: { ...base, movimientos }, error: null })
      .mockResolvedValueOnce({ data: [{ movimiento: id, folio: "P241" }], error: null })
      .mockResolvedValueOnce({ data: [{ movimiento: evergreen }], error: null });
    const estado = await fetchEstadoCuentaBancario("cuenta", "2026-12-01", "2026-12-31");
    expect(estado.movimientos).toMatchObject(movimientos);
    expect(filasEstadoCuentaExport(estado.movimientos, "MXN")).toMatchObject([
      { estado: "Cobrado · REP P241", entrada: "MXN 63,220.00", saldo: "MXN 64,220.00" },
      { estado: "Reintegro conciliado", entrada: "MXN 63,000.00", saldo: "MXN 127,220.00" },
    ]);
  });

  it("propaga errores de autorización y validación de la RPC", async () => {
    const error = new Error("LC_ESTADO_CUENTA_SIN_ACCESO");
    rpc.mockResolvedValue({ data: null, error });
    await expect(fetchEstadoCuentaBancario("otra", "2026-10-01", "2026-10-02")).rejects.toBe(error);
  });
});
