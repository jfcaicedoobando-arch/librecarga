export function fechaIso(v: unknown): string | null {
  if (v instanceof Date && Number.isFinite(v.getTime())) {
    const p = (n: number) => String(n).padStart(2, "0");
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
  }
  const s = String(v ?? "").trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:T\d\d:\d\d:\d\d(?:\.\d+)?Z?)?$/.exec(s);
  const mx = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  const partes = iso ? iso.slice(1) : mx?.slice(1).reverse();
  if (!partes) return null;
  const fecha = partes.map(p => p.padStart(2, "0")).join("-");
  const date = new Date(fecha + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(fecha) ? fecha : null;
}

export function numero(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  const s = String(v ?? "").trim().replace(/^USD\s*|\s*USD$/gi, "").replace(/^\$\s*/, "");
  if (!s) return null;
  if (/^\d+(?:\.\d+)?$/.test(s)) return Number.isFinite(Number(s)) ? Number(s) : NaN;
  // Una coma seguida de tres cifras puede ser decimal o de miles.
  if (/^\d{1,3}(,\d{3})+\.\d+$/.test(s)) return Number(s.replaceAll(",", ""));
  if (/^(?:\d+|\d{1,3}(\.\d{3})+),\d{1,2}$/.test(s)) return Number(s.replaceAll(".", "").replace(",", "."));
  return NaN;
}
