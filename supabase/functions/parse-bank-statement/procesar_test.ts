import { strict as assert } from "node:assert";
import { PDFDocument } from "npm:pdf-lib@1.17.1";
import type { AuthContext } from "../_shared/auth.ts";
import type { Logger } from "../_shared/logger.ts";
import { interpretarRespuesta, contarPaginas, solicitudIa } from "./extraccion.ts";
import { muestra } from "./multipagina.fixture.ts";
import { procesarEstado } from "./procesar.ts";
import { informeOriginal } from "./sellarLectura.ts";

const org = crypto.randomUUID();
Deno.test("el contrato del Gateway conserva campos y tipos sin palabras clave incompatibles", () => {
  const { parameters } = solicitudIa("sintetico").tools[0].function;
  const wire = JSON.stringify(parameters);
  assert.doesNotMatch(wire, /"(exclusiveMinimum|exclusiveMaximum|anyOf|pattern|\$schema|format)":/);
  assert.match(wire, /"amount":\{[^}]*"type":"number"/);
  assert.match(wire, /"effectiveFees":\{[^}]*"type":"number"/);
  assert.match(wire, /"nullable":true/);
});
const body = { cuenta: crypto.randomUUID(), id: crypto.randomUUID() };
const linea = { page: 2, date: "2026-02-12", amount: -10.15, description: "Cargo", reference: "A1" };
const lectura = {
  bank: "BBVA", currency: "MXN", accountLast4: "0001", from: "2026-02-01", to: "2026-02-28",
  opening: 100, closing: 89.85, credits: 0, debits: 10.15, creditCount: 0, debitCount: 1, readPages: [1, 2],
  lines: [linea], baseBreakdown: null,
};

function respuesta(data: unknown, name = "extraer_estado_bancario", finish_reason = "tool_calls") {
  return { choices: [{ finish_reason, message: {
    tool_calls: [{ function: { name, arguments: JSON.stringify(data) } }],
  } }] };
}

async function sintetico() {
  const pdf = await PDFDocument.create();
  pdf.addPage().drawRectangle({ width: 100, height: 40 });
  pdf.addPage().drawText("BBVA 0001 MXN 2026-02-01 a 2026-02-28\nInicial 100 Final 89.85 0 abonos 0.00 1 cargo 10.15\n2026-02-12 Cargo A1 -10.15");
  return pdf.saveAsBase64();
}

function entorno(opts: { data?: unknown; original?: string; cuenta?: boolean; descarga?: boolean; sello?: boolean; cuota?: unknown } = {}) {
  const historial: string[] = [];
  const consulta = {
    eq() { return this; },
    is() { return this; },
    maybeSingle: () => ({ data: opts.cuenta === false ? null : { id: body.cuenta } }),
  };
  const auth = {
    userId: "usuario",
    adminClient: {
      rpc: (fn: string, datos: { p_key: string; p_lectura: unknown; p_soporte: string; p_modelo: boolean }) => {
        if (fn === "banco_pdf_sellar") {
          historial.push(fn);
          if (opts.sello === false) return { error: { message: "LC_BANCO_PERMISO" } };
          assert.match(datos.p_soporte, /^sha256:[a-f0-9]{64}$/);
          return { data: { lectura: datos.p_lectura, modelReport: datos.p_modelo ? "model_reported" : "model_unreported" } };
        }
        historial.push(datos.p_key);
        assert.equal(fn, "check_ratelimit");
        return { data: opts.cuota ?? { ok: true } };
      },
    },
    anonClient: {
      from: () => ({ select: () => consulta }),
      rpc: (fn: string, p: unknown) => {
        historial.push(fn);
        assert.equal(fn, "banco_estado_pdf");
        assert.deepEqual(p, { p_cuenta: body.cuenta, p_accion: "extraer", p_datos: { id: body.id } });
        return { data: { base64: opts.original }, error: opts.descarga === false };
      },
    },
  } as unknown as AuthContext;
  const gateway = ({ payload }: { payload: Record<string, unknown> }) => {
    historial.push("gateway");
    const mensaje = JSON.stringify(payload);
    assert.ok(mensaje.includes("data:application/pdf;base64," + opts.original));
    assert.ok(mensaje.includes("extraer_estado_bancario"));
    assert.ok(!mensaje.includes(body.id));
    return Promise.resolve(Response.json(respuesta(opts.data ?? lectura)));
  };
  const params = { auth, org, body, cors: {}, apiKey: "ficticia", log: {} as Logger, gateway };
  return { params, historial };
}

Deno.test("solo acepta el original almacenado para la cuenta y sesión autorizadas", async () => {
  const { params, historial } = entorno({ original: await sintetico() });
  assert.equal((await procesarEstado({ ...params, body: { ...body, base64: "inyectado" } })).status, 400);
  assert.equal((await procesarEstado({ ...params, org: "" })).status, 400);
  assert.equal((await procesarEstado({ ...params, apiKey: undefined })).status, 503);
  assert.deepEqual(historial, []);
  const response = await procesarEstado(params);
  assert.equal(response.status, 200);
  const { lectura: result, modelReport } = await response.json();
  assert.equal(modelReport, "model_unreported");
  assert.equal(result.pages, 2);
  assert.equal(result.status, "review");
  assert.equal(result.lines[0].amount, -10.15);
  assert.ok(result.lines[0].id);
  assert.deepEqual(historial, ["parse-bank-statement:user:usuario", "parse-bank-statement:org:" + org,
    "banco_estado_pdf", "gateway", "banco_pdf_sellar"]);
});

Deno.test("si se revoca el piloto durante la extracción no devuelve el contenido ni errores internos", async () => {
  const { params, historial } = entorno({ original: await sintetico(), sello: false });
  const res = await procesarEstado(params);
  assert.equal(res.status, 503);
  assert.doesNotMatch(await res.text(), /LC_BANCO_PERMISO|lectura"|0001|BBVA|A1/);
  assert.deepEqual(historial.slice(-2), ["gateway", "banco_pdf_sellar"]);
});

Deno.test("identifica el reporte del modelo solo en el sobre del proveedor y fuera de la lectura", async () => {
  const { params } = entorno({ original: await sintetico() });
  const gateway = () => Promise.resolve(Response.json({ ...respuesta(lectura), model: "gemini-4-hydrogen" }));
  const result = await (await procesarEstado({ ...params, gateway })).json();
  assert.equal(result.modelReport, "model_reported");
  assert.equal(result.lectura.modelReport, undefined);
  assert.equal(result.model, undefined);
});

Deno.test("el cotejo conserva las repeticiones y distingue concepto y orden sin guardar texto libre", async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText("BBVA\nCuenta 0001\nMoneda MXN\nDesde 2026-02-01\nHasta 2026-02-28\n" +
    "Saldo inicial 100.00\nSaldo final 89.85\nAbonos 10.15\nCargos 20.30\n" +
    "2026-02-12 A1 Cargo 10.15 Cuota\n2026-02-12 A1 Cargo 10.15 Cuota\n2026-02-14 Z3 Abono 10.15 Venta");
  const bytes = Uint8Array.from(await pdf.save()).buffer;
  const cargo = { ...linea, page: 1, description: "Cuota" };
  const abono = { ...cargo, date: "2026-02-14", amount: 10.15, description: "Venta", reference: "Z3" };
  const r = interpretarRespuesta(respuesta({ ...lectura, readPages: [1], credits: 10.15, debits: 20.30,
    creditCount: 1, debitCount: 2, lines: [cargo, cargo, abono] }), 1);
  assert.ok(r);
  const correcto = await informeOriginal(bytes, r);
  assert.equal(correcto.diferencias, 0);
  assert.equal(correcto.coinciden, 3);
  assert.equal(correcto.campos, 9);
  const orden = await informeOriginal(bytes, { ...r, lines: [...r.lines].reverse() });
  assert.ok(orden.diferencias > 0);
  r.lines[0].description = "Otro concepto privado";
  const concepto = await informeOriginal(bytes, r);
  assert.equal(concepto.diferencias, 1);
  assert.doesNotMatch(JSON.stringify(concepto), /cuota|otro concepto|venta/i);
});

Deno.test("sin acceso, sin cuota o PDF inválido no consume IA", async () => {
  for (const [config, status] of [
    [{ cuenta: false }, 403],
    [{ cuota: { ok: false } }, 429],
    [{ cuota: { ok: "true" } }, 503],
    [{ descarga: false, original: "archivo" }, 403],
    [{ original: "archivo" }, 422],
  ] as const) {
    const { params, historial } = entorno(config);
    assert.equal((await procesarEstado(params)).status, status);
    assert.ok(!historial.includes("gateway"));
  }
  assert.equal(await contarPaginas(btoa("%PDF-1.7\ntruncado")), null);
  const sinFinal = atob(await sintetico()).replace("%%EOF", "");
  assert.equal(await contarPaginas(btoa(sinFinal)), null);
  const pdf = await PDFDocument.create();
  pdf.addPage();
  // Marcador sintético de protección. Nunca se intenta abrir con contraseña.
  pdf.context.trailerInfo.Encrypt = pdf.context.register(pdf.context.obj({ Filter: "Standard" }));
  const protegido = await pdf.saveAsBase64();
  const { params, historial } = entorno({ original: protegido });
  assert.equal((await procesarEstado(params)).status, 422);
  assert.ok(!historial.includes("gateway"));
});

Deno.test("errores del proveedor no filtran el detalle al cliente", async () => {
  const { params } = entorno({ original: await sintetico() });
  for (const status of [402, 429, 504, 200, 503]) {
    const gateway = () => Promise.resolve(new Response("datos privados", { status }));
    const res = await procesarEstado({ ...params, gateway });
    assert.equal(res.status, [402, 429, 504].includes(status) ? status : 502);
    assert.ok(!(await res.text()).includes("privados"));
  }
});

Deno.test("bloquea respuestas truncadas, instrucciones, fechas, precisión y páginas falsas", () => {
  assert.equal(interpretarRespuesta(respuesta(lectura, "otra_herramienta"), 2), null);
  assert.equal(interpretarRespuesta(respuesta(lectura, undefined, "length"), 2), null);
  for (const alteracion of [
    { status: "verified" }, { bank: "otro" }, { from: "2026-02-30" }, { opening: 3.525 },
    { lines: [{ ...linea, amount: -10.154 }] }, { lines: [{ ...linea, page: 3 }] },
    { readPages: [1, 2, 3] }, { lines: [{ ...linea, id: crypto.randomUUID() }] },
  ]) {
    assert.equal(interpretarRespuesta(respuesta({ ...lectura, ...alteracion }), 2), null);
  }
});

Deno.test("preserva faltantes y renglones iguales sin aparentar validación", () => {
  const r = interpretarRespuesta(respuesta({ ...lectura, bank: "BASE", currency: "USD", opening: null,
    readPages: [1], lines: [linea, linea] }), 2);
  assert.equal(r?.status, "review");
  assert.equal(r?.opening, null);
  assert.equal(r?.pages, 2);
  assert.deepEqual(r?.readPages, [1]);
  assert.notEqual(r?.lines[0].id, r?.lines[1].id);
});

for (const [bank, currency, pages] of [
  ["BBVA", "MXN", 24], ["BBVA", "USD", 4], ["BASE", "MXN", 6], ["BASE", "USD", 3],
] as const) {
  Deno.test(bank + " " + currency + " · PDF de " + pages + " páginas con movimientos en la hoja del resumen", async () => {
    const sample = await muestra(bank, currency, pages);
    const { params, historial } = entorno(sample);
    const response = await procesarEstado(params);
    assert.equal(response.status, 200);
    const result = (await response.json()).lectura;
    assert.equal(result.status, "review");
    assert.equal(result.pages, pages);
    assert.deepEqual(result.readPages, sample.data.readPages);
    assert.equal(result.bank, bank);
    assert.equal(result.currency, currency);
    assert.equal(result.accountLast4, sample.data.accountLast4);
    assert.equal(result.from, "2026-02-01");
    assert.equal(result.to, "2026-02-28");
    assert.equal(result.credits, 75.01);
    assert.equal(result.debits, 32.32);
    assert.equal(result.creditCount, bank === "BBVA" ? 2 : null);
    assert.equal(result.debitCount, bank === "BBVA" ? 4 : null);
    assert.equal(result.lines.length, 6);
    assert.equal(result.lines[0].page, bank === "BBVA" ? 2 : 1);
    assert.notEqual(result.lines[1].id, result.lines[2].id);
    assert.equal(result.lines[5].page, pages);
    assert.equal(historial.filter((h) => h === "gateway").length, 1);
  });
}

Deno.test("BASE descuenta la bonificación, no crea movimientos ni adopta conteos o totales inventados", () => {
  const base = { deposits: 0, interest: 0, withdrawals: 0, fees: 0.01, discounts: 0.01, effectiveFees: 0, taxOnFees: 0 };
  const data = { ...lectura, bank: "BASE", closing: 100, credits: 0.01, debits: 0.01, lines: [] };
  const leer = (baseBreakdown: unknown) => interpretarRespuesta(respuesta({ ...data, baseBreakdown }), 2);
  const r = leer(base);
  assert.equal(r?.credits, 0);
  assert.equal(r?.debits, 0);
  assert.equal(r?.creditCount, null);
  assert.equal(r?.debitCount, null);
  assert.deepEqual(r?.lines, []);
  assert.equal(r?.status, "review");
  for (const change of [{ effectiveFees: 0.01 }, { fees: null }, { taxOnFees: null }, { fees: 0.001 }]) {
    assert.equal(leer({ ...base, ...change })?.debits, null);
  }
  assert.equal(leer({ ...base, interest: null })?.credits, null);
  assert.equal(leer(null)?.debits, null);
  const fechaNoImpresa = interpretarRespuesta(respuesta({ ...data, baseBreakdown: base, lines: [
    { ...linea, settlementDate: linea.date },
  ] }), 2);
  assert.equal(fechaNoImpresa?.lines[0]?.date, linea.date);
  assert.equal(fechaNoImpresa?.lines[0]?.settlementDate, undefined);
});

Deno.test("una cancelación por demora deja el documento para reintento sin guardar una lectura", async () => {
  const { params, historial } = entorno({ original: await sintetico() });
  const gateway = () => Promise.reject(new DOMException("detalles del proveedor", "AbortError"));
  const response = await procesarEstado({ ...params, gateway });
  assert.equal(response.status, 504);
  assert.ok(!(await response.text()).includes("proveedor"));
  assert.equal(historial.filter((s) => s === "banco_estado_pdf").length, 1);
});
