// Referencia en centavos. No importa código de los dos ERP ni consulta sus tablas.
import assert from "node:assert/strict";
export const expected = {
  M0: {
    count: 5,
    lines: 15,
    side: 2072600,
    balance: 3160000,
    assets: 2850000,
    liabilities: 160000,
    equity: 2690000,
    profit: 690000,
    cash: 2079400,
    customers: 696000,
    vat: 49600,
    suspense: 25000,
  },
  M1: {
    count: 6,
    lines: 18,
    side: 2420600,
    balance: 3160000,
    assets: 2550000,
    liabilities: 160000,
    equity: 2390000,
    profit: 390000,
    cash: 1731400,
    customers: 696000,
    vat: 97600,
    suspense: 25000,
  },
};
export function cents(value) {
  assert.match(value, /^-?\d+\.\d{2}$/);
  return Math.round(Number(value) * 100);
}
export function control(key, entries) {
  const net = { cash: 2000000, capital: -2000000 };
  let debit = 0,
    credit = 0;
  for (const entry of entries) {
    assert.equal(
      entry.reduce((n, [, v]) => n + v, 0),
      0,
    );
    for (const [id, v] of entry) {
      assert.ok(Number.isSafeInteger(v));
      net[id] = (net[id] ?? 0) + v;
      if (v > 0) debit += v;
      else credit -= v;
    }
  }
  const { cash, customers, vat, suspense, pending, collected, sales, freight, fees, capital } = net;
  const assets = cash + customers + vat + suspense;
  const profit = -sales - freight - fees;
  const liabilities = -pending - collected;
  const equity = -capital + profit;
  assert.equal(assets, liabilities + equity);
  assert.equal(debit, credit);
  const balance = Object.values(net).reduce((sum, n) => sum + Math.max(0, n), 0);
  const actual = {
    count: entries.length,
    lines: entries.flat().length,
    side: credit,
    balance,
    assets,
    liabilities,
    equity,
    profit,
    cash,
    customers,
    vat,
    suspense,
  };
  assert.deepEqual(actual, expected[key]);
  return actual;
}
