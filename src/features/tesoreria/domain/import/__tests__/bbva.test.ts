/**
 * Tests del parser de estado de cuenta BBVA.
 * Cubrimos la API pública `parseEstadoCuentaBBVA` con archivos CSV
 * sintéticos para ejercitar:
 *  - detección de header en filas intermedias,
 *  - parseo de fechas DD/MM/YYYY y DD-MMM-YYYY,
 *  - cargos vs abonos (montos con $ y comas),
 *  - filtrado de filas vacías / sin monto,
 *  - hash_dedupe estable y único por movimiento,
 *  - error cuando no hay encabezados reconocibles.
 *
 * No se mockea papaparse: corre real (ligero) para validar integración.
 */
import { describe, it, expect } from "vitest";
import { parseFecha } from "../bbva.parsers";
import { parseEstadoCuentaBBVA } from "../bbva";

function csvFile(name: string, body: string): File {
  const f = new File([body], name, { type: "text/csv" });
  // jsdom no implementa Blob.prototype.text(); lo polyfileamos puntualmente
  // sólo para este test (evitamos contaminar el setup global).
  if (typeof f.text !== "function") {
    (f as unknown as { text: () => Promise<string> }).text = async () => body;
  }
  return f;
}

const HEADER = "FECHA,DESCRIPCION,REFERENCIA,CARGO,ABONO,SALDO";

describe("parseEstadoCuentaBBVA", () => {
  it.each([
    ["FECHA,CONCEPTO,CARGO,ABONO,DEPÓSITO,SALDO", "09/12/2026,A,,50,,100", "09/12/2026,B,,,200,300", "abono"],
    ["FECHA,CONCEPTO,CARGO,RETIRO,ABONO,SALDO", "09/12/2026,A,50,,,100", "09/12/2026,B,,20,,80", "cargo"],
  ])("FIN116-005 detiene el archivo con columnas monetarias ambiguas", async (encabezado, filaA, filaB, tipo) => {
    await expect(parseEstadoCuentaBBVA(csvFile("columnas.csv", [encabezado, filaA, filaB].join("\n"))))
      .rejects.toThrow(`varias columnas de ${tipo}`);
  });
  it.each([
    ["01/01/2000", "2000-01-01"], ["31/12/2099", "2099-12-31"], ["29/02/2024", "2024-02-29"],
    ["31/12/1999", null], ["01/01/2100", null],
  ] as const)("aplica el mismo calendario a texto, fecha y serial Excel para %s", (texto, esperado) => {
    const [d, m, y] = texto.split("/").map(Number);
    const fecha = new Date(Date.UTC(y, m - 1, d));
    const serial = fecha.getTime() / 86_400_000 + 25569;
    for (const entrada of [texto, fecha, serial]) expect(parseFecha(entrada)).toBe(esperado);
  });
  it.each([0, NaN, Infinity, Number.MAX_VALUE, new Date(NaN)])("descarta la fecha Excel ilegible %s", (raw) => {
    expect(parseFecha(raw)).toBeNull();
  });

  it("conserva cargo, abono y saldo con separadores de México y coma decimal", async () => {
    const csv = [
      "FECHA;DESCRIPCION;REFERENCIA;CARGO;ABONO;SALDO",
      "01/05/2026;Retiro;R1;12,34;;87,66",
      "01/05/2026;Depósito;R2;;1.234,50;1.322,16",
      "01/05/2026;Retiro;R3;(1,234.50);;87.66",
      "01/05/2026;Saldo ilegible;R4;1,25;;1.2,3.4",
      "01/05/2026;Comisión;R5;.50;;87.16",
    ].join("\n");
    const { movimientos, ilegibles } = await parseEstadoCuentaBBVA(csvFile("importes.csv", csv));
    expect(movimientos.map(({ cargo, abono, saldo }) => [cargo, abono, saldo])).toEqual([
      [12.34, 0, 87.66], [0, 1234.5, 1322.16], [1234.5, 0, 87.66], [0.5, 0, 87.16],
    ]);
    expect(ilegibles).toHaveLength(1);
    expect(ilegibles[0]).toMatchObject({ fila: 5, valor: expect.stringContaining("1.2,3.4") });
  });

  it("parsea un CSV simple con cargo y abono", async () => {
    const csv = [
      "Estado de cuenta - BBVA",
      "Periodo: MAY 2026",
      "",
      HEADER,
      "01/05/2026,PAGO PROVEEDOR,REF001,\"$1,234.50\",,98765.43",
      "02/05/2026,DEPOSITO CLIENTE,REF002,,\"$5,000.00\",103765.43",
    ].join("\n");
    const movs = await parseMovs(csvFile("bbva.csv", csv));
    expect(movs).toHaveLength(2);
    expect(movs[0]).toMatchObject({
      fecha: "2026-05-01",
      concepto: "PAGO PROVEEDOR",
      referencia: "REF001",
      cargo: 1234.5,
      abono: 0,
      saldo: 98765.43,
    });
    expect(movs[1]).toMatchObject({
      fecha: "2026-05-02",
      cargo: 0,
      abono: 5000,
    });
    expect(movs[0].hash_dedupe).toMatch(/^[a-f0-9]{40}$/);
    expect(movs[0].hash_dedupe).not.toBe(movs[1].hash_dedupe);
  });

  it("acepta fechas DD-MMM-YYYY en español", async () => {
    const csv = [
      HEADER,
      "15-MAY-2026,TRANSFERENCIA,REF,100,,",
      "1-ENE-26,CARGO INICIAL,REF,50,,",
    ].join("\n");
    const movs = await parseMovs(csvFile("bbva.csv", csv));
    expect(movs.map((m) => m.fecha)).toEqual(["2026-05-15", "2026-01-01"]);
  });

  it("filtra filas vacías y filas sin cargo ni abono", async () => {
    const csv = [
      HEADER,
      "01/05/2026,MOV CON MONTO,R,100,,",
      ",,,,,",
      "02/05/2026,MOV SIN MONTO,R,,,",
    ].join("\n");
    const movs = await parseMovs(csvFile("bbva.csv", csv));
    expect(movs).toHaveLength(1);
    expect(movs[0].concepto).toBe("MOV CON MONTO");
  });

  /** Helper: la mayoría de las pruebas sólo mira los movimientos legibles. */
  const parseMovs = async (f: File) =>
    (await parseEstadoCuentaBBVA(f)).movimientos;

  it("lanza error si no hay encabezados reconocibles", async () => {
    const csv = "col1,col2,col3\n1,2,3\n";
    await expect(parseEstadoCuentaBBVA(csvFile("bad.csv", csv))).rejects.toThrow(
      /encabezados/i,
    );
  });

  it("normaliza encabezados con variantes (RETIRO/DEPOSITO)", async () => {
    const csv = [
      "FECHA OPER,CONCEPTO,FOLIO,RETIRO,DEPOSITO,SALDO",
      "03/05/2026,COMISION,F1,55.5,,",
      "04/05/2026,ABONO,F2,,200,",
    ].join("\n");
    const movs = await parseMovs(csvFile("bbva.csv", csv));
    expect(movs).toHaveLength(2);
    expect(movs[0].cargo).toBe(55.5);
    expect(movs[1].abono).toBe(200);
  });

  it("hash_dedupe es determinista para el mismo movimiento", async () => {
    const csv = [HEADER, "01/05/2026,X,R,10,,"].join("\n");
    const a = await parseMovs(csvFile("a.csv", csv));
    const b = await parseMovs(csvFile("b.csv", csv));
    expect(a[0].hash_dedupe).toBe(b[0].hash_dedupe);
  });

  it("N32: dos movimientos idénticos el mismo día se conservan con hashes distintos", async () => {
    const csv = [
      HEADER,
      '05/05/2026,COMISION SPEI,,"$150.00",,1000.00',
      '05/05/2026,COMISION SPEI,,"$150.00",,850.00',
    ].join("\n");
    const movs = await parseMovs(csvFile("bbva.csv", csv));
    expect(movs).toHaveLength(2);
    expect(movs[0].hash_dedupe).not.toBe(movs[1].hash_dedupe);
  });

  it("N32: el sufijo ordinal es determinista (mismo archivo → mismos hashes)", async () => {
    const csv = [
      HEADER,
      '05/05/2026,COMISION SPEI,,"$150.00",,1000.00',
      '05/05/2026,COMISION SPEI,,"$150.00",,850.00',
    ].join("\n");
    const a = await parseMovs(csvFile("a.csv", csv));
    const b = await parseMovs(csvFile("b.csv", csv));
    expect(a.map((m) => m.hash_dedupe)).toEqual(b.map((m) => m.hash_dedupe));
  });

  it("N33: una fecha inválida (31/02) descarta sólo su fila, no el lote", async () => {
    const csv = [
      HEADER,
      '31/02/2026,FECHA MALA,REFX,"$100.00",,1000.00',
      '02/05/2026,DEPOSITO CLIENTE,REF002,,"$5,000.00",103765.43',
    ].join("\n");
    const { movimientos, ilegibles } = await parseEstadoCuentaBBVA(
      csvFile("bbva.csv", csv),
    );
    expect(movimientos).toHaveLength(1);
    expect(movimientos[0].fecha).toBe("2026-05-02");
    // Defecto 3: la fila descartada se reporta, no se pierde en silencio.
    expect(ilegibles).toHaveLength(1);
    expect(ilegibles[0].fila).toBe(2);
  });

  it("N33: un archivo MM/DD (mes primero) aborta con mensaje claro", async () => {
    const csv = [
      HEADER,
      '12/31/2026,MONTH FIRST A,REF1,"$100.00",,1000.00',
      '11/30/2026,MONTH FIRST B,REF2,"$200.00",,1200.00',
      '10/29/2026,MONTH FIRST C,REF3,"$300.00",,1500.00',
    ].join("\n");
    await expect(parseEstadoCuentaBBVA(csvFile("bbva.csv", csv))).rejects.toThrow(/MM\/DD\/AAAA/);
  });
});

describe("Estructura del extracto", () => {
  it.each([
    ['01/05/2026,Abono,REF,,12,34,112,34', /encontraron 8/],
    ['01/05/2026,Abono,REF,,12', /encontraron 5/],
    ['01/05/2026,Abono,REF,,40,"100', /sintaxis CSV/],
  ])("descarta y explica la fila %s", async (fila, motivo) => {
    const parsed = await parseEstadoCuentaBBVA(csvFile("columnas.csv", [HEADER, fila].join("\n")));
    expect(parsed.movimientos).toEqual([]);
    expect(parsed.ilegibles).toEqual([expect.objectContaining({ fila: 2, motivo: expect.stringMatching(motivo) })]);
  });

  it("conserva la precisión de cantidades válidas y rechaza un monto que perdería dígitos", async () => {
    const csv = [HEADER, '01/05/2026,Abono,REF,,"12,34",112.34',
      "02/05/2026,Fracción,R2,,0.004,112.344",
      "03/05/2026,Desborde,R3,,9007199254740993,"].join("\n");
    const parsed = await parseEstadoCuentaBBVA(csvFile("precision.csv", csv));
    expect(parsed.movimientos.map((m) => [m.abono, m.saldo])).toEqual([[12.34, 112.34], [0.004, 112.344]]);
    expect(parsed.ilegibles.map((f) => f.fila)).toEqual([4]);
  });
});
