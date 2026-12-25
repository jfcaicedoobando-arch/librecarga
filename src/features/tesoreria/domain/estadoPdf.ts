import { z } from "zod";

export const MAX_LINEAS_PDF = 5000;
export const MAX_PAGINAS_PDF = 500;
const pagina = z.number().int().min(1).max(MAX_PAGINAS_PDF);
const conteo = z.number().int().min(0).max(MAX_LINEAS_PDF).nullable();
const importe = z.number().refine((n) => Math.abs(n) < 1e12 && /^-?\d+(?:\.\d{1,2})?$/.test(String(n)));
const suma = importe.refine((n) => n >= 0).nullable();

// El transporte admite borradores incompletos. La revisión exige más que el esquema.
export const lecturaPdf = z.object({
  status: z.enum(["review", "verified"]),
  bank: z.enum(["BBVA", "BASE"]).nullable(),
  accountLast4: z.string().regex(/^\d{4}$/).nullable(),
  currency: z.enum(["MXN", "USD"]).nullable(),
  from: z.iso.date().nullable(),
  to: z.iso.date().nullable(),
  opening: importe.nullable(),
  closing: importe.nullable(),
  credits: suma,
  debits: suma,
  creditCount: conteo,
  debitCount: conteo,
  pages: pagina.nullable(),
  readPages: z.array(pagina).max(MAX_PAGINAS_PDF),
  lines: z.array(z.object({
    id: z.uuid(),
    date: z.union([z.iso.date(), z.literal("")]),
    settlementDate: z.iso.date().optional(),
    reference: z.string().max(250),
    description: z.string().max(1000),
    amount: importe,
    page: pagina,
  })).max(MAX_LINEAS_PDF),
});

export type LecturaPdf = z.infer<typeof lecturaPdf>;
export type CuentaPdf = {
  id: string;
  organization_id: string;
  banco: string;
  numero_cuenta: string;
  moneda: string;
};

export function lecturaVacia(): LecturaPdf {
  return {
    status: "review", bank: null, accountLast4: null, currency: null, from: null, to: null,
    opening: null, closing: null, credits: null, debits: null, creditCount: null, debitCount: null,
    pages: null, readPages: [], lines: [],
  };
}

export function periodoPdf(mes: string) {
  const [anio, numero] = mes.split("-").map(Number);
  const fin = new Date(Date.UTC(anio, numero, 0)).getUTCDate();
  return { from: mes + "-01", to: mes + "-" + fin };
}

export function bancoPdf(nombre: string): LecturaPdf["bank"] {
  if (/\bBBVA\b/i.test(nombre)) return "BBVA";
  if (/\bBASE\b/i.test(nombre)) return "BASE";
  return null;
}

export function terminacionPdf(cuenta: CuentaPdf) {
  return cuenta.numero_cuenta.replace(/\D/g, "").slice(-4);
}

function centavos(valor: number | null) {
  return valor == null ? null : Math.round(valor * 100);
}

export function totalesPdf({ lines }: LecturaPdf) {
  const acumulado = { credits: 0, debits: 0, creditCount: 0, debitCount: 0 };
  for (const linea of lines) {
    const monto = Math.round(linea.amount * 100);
    if (monto > 0) {
      acumulado.creditCount++;
      acumulado.credits += monto;
    } else if (monto < 0) {
      acumulado.debitCount++;
      acumulado.debits -= monto;
    }
  }
  return acumulado;
}

function revisarCifras(l: LecturaPdf) {
  const avisos: string[] = [];
  const total = totalesPdf(l);
  if (centavos(l.credits) !== total.credits || l.creditCount !== total.creditCount)
    avisos.push("Revisa el importe y el número de abonos contra el resumen del banco.");
  if (centavos(l.debits) !== total.debits || l.debitCount !== total.debitCount)
    avisos.push("Revisa el importe y el número de cargos contra el resumen del banco.");
  const inicial = centavos(l.opening);
  const final = centavos(l.closing);
  if (inicial == null || final == null || inicial + total.credits - total.debits !== final)
    avisos.push("El saldo inicial más abonos menos cargos debe coincidir con el saldo final.");
  return avisos;
}

function revisarLineas(l: LecturaPdf, desde: string, hasta: string) {
  const avisos: string[] = [];
  const paginas = new Set(l.readPages);
  if (!l.pages || paginas.size !== l.pages || paginas.size !== l.readPages.length ||
      l.readPages.some((n) => n > (l.pages ?? 0)))
    avisos.push("Comprueba todas las páginas del original, incluidas las que no tienen movimientos.");
  const ids = new Set<string>();
  const errores: number[] = [];
  l.lines.forEach((linea, i) => {
    if (!linea.description.trim() || linea.date < desde || linea.date > hasta || !linea.amount ||
        !paginas.has(linea.page) || ids.has(linea.id)) errores.push(i + 1);
    ids.add(linea.id);
  });
  if (errores.length)
    avisos.push("Revisa página, fecha, descripción e importe en las filas " + errores.slice(0, 5).join(", ") +
      (errores.length > 5 ? " y " + (errores.length - 5) + " más." : "."));
  return avisos;
}

export function revisarLecturaPdf(l: LecturaPdf, cuenta: CuentaPdf, periodo: { from: string; to: string }) {
  if (!lecturaPdf.safeParse(l).success)
    return ["Corrige los formatos. Usa fechas válidas, cuatro dígitos de cuenta e importes con hasta dos decimales."];
  const avisos: string[] = [];
  if (!l.bank || l.bank !== bancoPdf(cuenta.banco) || l.accountLast4 !== terminacionPdf(cuenta))
    avisos.push("Verifica el banco y los últimos cuatro dígitos de la cuenta seleccionada.");
  if (l.currency !== cuenta.moneda) avisos.push("La moneda debe coincidir con la cuenta.");
  if (l.from !== periodo.from || l.to !== periodo.to)
    avisos.push("Comprueba que el periodo del PDF coincida con el periodo elegido.");
  return [...avisos, ...revisarCifras(l), ...revisarLineas(l, periodo.from, periodo.to)];
}
