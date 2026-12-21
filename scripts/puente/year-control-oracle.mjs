// Independent arithmetic in integer cents. Do not consume SQL amounts or ERP helpers.
// Opening MXN bank 15,000; AR/AP 464/232 incl. VAT and six unpaid USD 60 bills.
export function reference(date) {
  const [, month, day] = date.split("-").map(Number);
  let due = 46_400,
    owed = 23_200,
    usd = 36_000,
    eur = 0;
  let debit = 1_500_000 + due + owed + 666_000,
    journals = 9;
  const bank = { "102-01": 1_500_000 };
  let revenue, costs, taxSales, taxPurchases, exclusive;
  function journal(amount) {
    debit += amount;
    journals++;
  }
  for (let m = 1; m <= month; m++) {
    const through = m === month ? day : 31;
    const sale = 1000 + 13 * m,
      purchase = 500 + 7 * m;
    revenue = through >= 5 ? sale * 100 : 0;
    costs = through >= 6 ? purchase * 100 : 0;
    taxSales = through >= 5 ? sale * 16 : 0;
    taxPurchases = through >= 6 ? purchase * 16 : 0;
    exclusive = m === 9 && through >= 13 ? 7_125 : 0;
    const oldAR = due,
      oldAP = owed;
    if (through >= 5) {
      due += sale * 116;
      journal(sale * 116);
    }
    if (through >= 6) {
      owed += purchase * 116;
      journal(purchase * 116);
    }
    if (m === 5 && through >= 8) {
      eur += 4000;
      costs += 80_000;
      journal(80_000);
    }
    const early = m > 8 ? "102-02" : "102-01";
    if (through >= 8) {
      due -= oldAR;
      bank[early] += oldAR;
      journal(oldAR);
    }
    if (through >= 9) {
      owed -= oldAP;
      bank[early] -= oldAP;
      journal(oldAP);
    }
    if (m === 8 && through >= 10) {
      bank["102-02"] = 400_000;
      journal(400_000);
    }
    if (exclusive) journal(exclusive);
    if (m === 9 && through >= 17) {
      usd -= 2000;
      bank["102-02"] -= 37_000;
      journal(37_000);
    }
    const late = m >= 8 ? "102-02" : "102-01";
    if (through >= 18) {
      bank[late] += sale * 58;
      due -= sale * 58;
      journal(sale * 58);
    }
    if (through >= 19) {
      bank[late] -= purchase * 58;
      owed -= purchase * 58;
      journal(purchase * 58);
    }
  }
  const metrics = {
    cxc: due,
    cxp: owed + (usd * 185) / 10 + eur * 20,
    banks: bank["102-01"] + (bank["102-02"] || 0),
    revenue,
    costs,
  };
  return { metrics, bank, usd, eur, taxSales, taxPurchases, exclusive, debit, journals };
}

// Test perturbations independent of the actual ledger output.
export function expectedFault(date, metric) {
  const start = date.slice(0, 7);
  switch (metric) {
    case "cxc":
      return date >= "2026-02-14" ? 1 : 0;
    case "revenue":
      return start === "2026-02" && date >= "2026-02-14" ? 1 : 0;
    case "banks":
    case "cxp":
      return date >= "2026-08-14" ? -1900 : 0;
    case "costs":
      return start === "2026-09" && date >= "2026-09-13" ? -7125 : 0;
    default:
      throw Error("Métrica desconocida");
  }
}
