import { PDFDocument } from "npm:pdf-lib@1.17.1";

// Ningún archivo bancario de clientes. La lectura de referencia simula exclusivamente el proveedor.
export async function muestra(bank: "BBVA" | "BASE", currency: "MXN" | "USD", pages: number) {
  const esBase = bank === "BASE";
  const accountLast4 = currency === "MXN" ? "1001" : "1002";
  const moneda = currency === "MXN" ? "Moneda Nacional" : "Dolar Americano";
  const resumen = esBase ? 1 : 2;
  const baseBreakdown = esBase
    ? { deposits: 75, interest: 0.01, withdrawals: 30, fees: 2.01, discounts: 0.01, effectiveFees: 2, taxOnFees: 0.32 }
    : null;
  const encabezado = esBase
    ? [
      "Depósitos/Abonos ( + ) 75.00     Desglose de comisiones 2.00",
      "Intereses Pagados ( + ) 0.01", "Retiros/Cargos ( - ) 30.00",
      "Comisiones cobradas ( - ) 2.01", "Descuentos ( + ) 0.01",
      "COMISIONES EFECTIVAMENTE COBRADAS (-) 2.00", "IVA sobre comisiones (-) 0.32",
    ]
    : ["2 abonos 75.01", "4 cargos 32.32", "Comisiones incluidas en cargos 2.00"];
  const lines = [
    [resumen, "2026-02-01", "REF1", "Depósito", 75],
    [resumen, "2026-02-02", "REF2", "Retiro", -15],
    [resumen, "2026-02-02", "REF2", "Retiro", -15],
    [pages - 1, "2026-02-20", "REF3", "Comisión", -2],
    [pages - 1, "2026-02-20", "REF4", "IVA", -0.32],
    [pages, "2026-02-28", "REF5", "Intereses", 0.01],
  ] as const;
  const pdf = await PDFDocument.create();
  const readPages = Array.from({ length: pages }, (_, i) => i + 1);
  for (const n of readPages) {
    const sheet = pdf.addPage();
    if (n < resumen) {
      sheet.drawRectangle({ x: 10, y: 550, width: 120, height: 45 });
      continue;
    }
    const texto = [bank + "    Página " + n + " de " + pages];
    if (n === resumen) {
      texto.push("Cuenta " + accountLast4 + " " + moneda + "   2026-02-01 a 2026-02-28",
        "Saldo inicial 100.00    Saldo final 142.69", ...encabezado);
    }
    for (const [page, date, reference, description, amount] of lines) {
      if (page === n) texto.push([date, reference, description, amount.toFixed(2)].join("   "));
    }
    sheet.drawText(texto.join("\n"), { x: 20, y: 810, size: 11, lineHeight: 19 });
  }
  return {
    original: await pdf.saveAsBase64(),
    data: {
      bank, currency, accountLast4, from: "2026-02-01", to: "2026-02-28",
      opening: 100, closing: 142.69, credits: esBase ? null : 75.01, debits: esBase ? null : 32.32,
      creditCount: esBase ? null : 2, debitCount: esBase ? null : 4, readPages, baseBreakdown,
      lines: lines.map(([page, date, reference, description, amount]) => ({ page, date, reference, description, amount })),
    },
  };
}
