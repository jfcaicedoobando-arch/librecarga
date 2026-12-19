import { describe, expect, it } from "vitest";
import {
  estadoCuentaACsv,
  filasAgingExport,
  filasAperturaExport,
  filasMovimientosExport,
  filasSaldosExport,
  nombreArchivoEstadoCuenta,
} from "@/features/proveedor/services/estadoCuentaExport";
import type {
  AgingMonedaProveedor,
  MovimientoConSaldo,
} from "@/features/proveedor/domain/movimientosProveedor";

const movimiento: MovimientoConSaldo = {
  fecha: "2026-01-10T00:00:00Z",
  tipo: "Factura",
  ref_id: "f1",
  folio: "FP-000001",
  referencia: "=SUM(A1)",
  expediente: "ELIMP00001",
  embarque_id: null,
  moneda: "usd",
  cargo: 1000.005,
  abono: 0,
  detalle: null,
  saldo: 1000.01,
};

describe("filasMovimientosExport", () => {
  it("normaliza fecha, moneda y montos a dos decimales", () => {
    const [fila] = filasMovimientosExport([movimiento]);
    expect(fila.fecha).toBe("2026-01-10");
    expect(fila.moneda).toBe("USD");
    expect(fila.cargo).toBe("1000.01");
    expect(fila.abono).toBe("0.00");
  });
});

describe("filasAgingExport", () => {
  it("emite las cinco cubetas por moneda", () => {
    const aging: AgingMonedaProveedor[] = [
      {
        moneda: "MXN",
        buckets: { Vigente: 100, "1-30": 0, "31-60": 50, "61-90": 0, "90+": 0 },
        conteo: 2,
        total: 150,
        vencido: 50,
      },
    ];
    const filas = filasAgingExport(aging);
    expect(filas).toHaveLength(5);
    expect(filas[0]).toEqual({ moneda: "MXN", etiqueta: "Vigente", saldo: "100.00" });
  });
});

describe("estadoCuentaACsv", () => {
  it("neutraliza fórmulas y arma cinco bloques", () => {
    const csv = estadoCuentaACsv(
      "HK LS Limited",
      { desde: "2026-01-01", hasta: "2026-01-31" },
      filasMovimientosExport([movimiento]),
      filasSaldosExport([{ moneda: "usd", cargos: 1000, abonos: 0, saldo: 1000 }]),
      { aging: filasAgingExport([
        {
          moneda: "USD",
          buckets: { Vigente: 0, "1-30": 600, "31-60": 0, "61-90": 0, "90+": 0 },
          conteo: 1,
          total: 600,
          vencido: 600,
        },
      ]) },
    );
    expect(csv).toContain("Proveedor");
    expect(csv).toContain("Saldo global");
    expect(csv).toContain("'=SUM(A1)");
    expect(csv).toContain("Antigüedad");
    expect(csv.split("\n\n")).toHaveLength(5);
  });

  it("exporta apertura por moneda antes del detalle sin confundirla con saldo global (AUD113)", () => {
    const csv = estadoCuentaACsv(
      "Proveedor", { desde: "2026-10-04", hasta: "2026-10-05" },
      filasMovimientosExport([{ ...movimiento, moneda: "MXN", cargo: 3, saldo: 4149.1 }]),
      filasSaldosExport([{ moneda: "MXN", cargos: 4474.1, abonos: 325, saldo: 4149.1 }]),
      { apertura: filasAperturaExport([{ moneda: "MXN", saldo: 4146.1 }, { moneda: "EUR", saldo: -12.34 }]) },
    );
    const bloques = csv.split("\n\n");
    expect(bloques[1]).toContain("Saldo inicial del periodo");
    expect(bloques[1]).toContain("Antes del 2026-10-04,MXN,4146.10");
    expect(bloques[1]).toContain("Antes del 2026-10-04,EUR,-12.34");
    expect(bloques[2]).toContain("MXN,3.00,0.00,4149.10");
    expect(bloques[3]).toContain("Saldo global");
    expect(bloques[3]).toContain("MXN,4474.10,325.00,4149.10");
  });

  it("soporta estado de cuenta sólo-antigüedad (sin movimientos)", () => {
    const csv = estadoCuentaACsv(
      "HK LS Limited",
      { desde: "2026-01-01", hasta: "2026-01-31" },
      [],
      [],
      { aging: filasAgingExport([
        {
          moneda: "MXN",
          buckets: { Vigente: 0, "1-30": 0, "31-60": 0, "61-90": 0, "90+": 5000 },
          conteo: 1,
          total: 5000,
          vencido: 5000,
        },
      ]) },
    );
    expect(csv).toContain("5000.00");
  });

  it("declara columnas numéricas en detalle, totales y antigüedad sin neutralizar negativos finitos", () => {
    const csv = estadoCuentaACsv(
      "Proveedor Neg",
      { desde: "2026-01-01", hasta: "2026-01-31" },
      filasMovimientosExport([{ ...movimiento, referencia: "-5+1", cargo: 0, abono: 50, saldo: -50 }]),
      filasSaldosExport([{ moneda: "USD", cargos: 0, abonos: 50, saldo: -50 }]),
      { aging: filasAgingExport([
        {
          moneda: "USD",
          buckets: { Vigente: -50, "1-30": 0, "31-60": 0, "61-90": 0, "90+": 0 },
          conteo: 1,
          total: -50,
          vencido: 0,
        },
      ]) },
    );
    const bloques = csv.split("\n\n");
    expect(bloques[2]).toContain("'-5+1,USD,0.00,50.00,-50.00");
    expect(bloques[3]).toContain("USD,0.00,50.00,-50.00");
    expect(bloques[4]).toContain("USD,Vigente,-50.00");
  });
});

describe("nombreArchivoEstadoCuenta", () => {
  it("genera un nombre seguro con acentos normalizados", () => {
    expect(nombreArchivoEstadoCuenta("Logística Ñandú S.A.", "2026-01-31", "pdf")).toBe(
      "estado-cuenta-logistica-nandu-s-a-2026-01-31.pdf",
    );
  });

  it("usa un nombre por defecto si el proveedor no tiene texto útil", () => {
    expect(nombreArchivoEstadoCuenta("###", "2026-01-31", "csv")).toBe(
      "estado-cuenta-proveedor-2026-01-31.csv",
    );
  });
});
