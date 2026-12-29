import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { extraerPublicacionDof, fetchEurBanxico, fetchUsdDof, filaFechaIso } from "./banxicoDof.ts";
import { cotejarLiquidacion, publicacionUsd } from "./banxicoDofUsd.ts";

const indicador = (fecha: string, valor: string, codIndicador = 1) =>
  ({ codTipoIndicador: 158, codIndicador, fecha, valor });
const sidof = (...filas: unknown[]) => ({
  messageCode: 200, response: "OK", ListaIndicadores: filas, TotalIndicadores: filas.length,
});
const sie = (datos: Array<{ fecha: string; dato: string }>, idSerie = "SF60653") => ({ bmx: { series: [{ idSerie, datos }] } });
const fecha = "2026-08-20";
const pago = new Date("2026-08-21T05:59:59Z"); // 20/08 23:59:59 en CDMX
const previa = indicador("19-08-2026", "17.0638", 39671);
const esperado = { fechaAplicada: "2026-08-19", tc: 17.0638 };
const liquidacion = { fecha: "20/08/2026", dato: "17.0638" };

Deno.test("USD usa publicaciones reales anteriores al pago, incluidos puentes y cambios de año", () => {
  // Indicador 158 del SIDOF. El día a la izquierda es la fecha de pago.
  for (const [objetivo, publicada, valor] of [
    ["2026-08-13", "12-08-2026", "17.1092"],
    ["2026-08-18", "17-08-2026", "17.0218"],
    ["2026-08-20", "19-08-2026", "17.0638"],
    ["2026-08-27", "26-08-2026", "16.9460"],
    ["2026-08-23", "21-08-2026", "16.9583"],
    ["2026-12-28", "24-12-2026", "19.9072"],
  ]) {
    assertEquals(publicacionUsd(sidof(indicador(publicada, valor)), objetivo), {
      fechaAplicada: publicada.split("-").reverse().join("-"), tc: Number(valor),
    });
  }
  assertEquals(publicacionUsd(sidof(indicador("31-12-2025", "18.00")), "2026-01-02")?.fechaAplicada, "2025-12-31");
  assertEquals(publicacionUsd(sidof(previa, indicador("18-08-2026", "17.0245")), fecha), esperado);
});

Deno.test("SIDOF rechaza estados anómalos, truncamiento, mezcla de indicadores, duplicados o datos obsoletos", () => {
  for (const mal of [
    null, {}, sidof(), sidof(undefined), { ...sidof(previa), messageCode: 404 },
    { ...sidof(previa), response: "ERROR" }, { ...sidof(previa), TotalIndicadores: 2 },
    sidof({ ...previa, codTipoIndicador: 159 }), sidof({ ...previa, codIndicador: -1 }),
    sidof(previa, { ...previa, codIndicador: 19, valor: "15.77" }),
    sidof(previa, { ...previa, fecha: "18-08-2026" }),
    sidof(indicador("12-08-2026", "17.1092")), sidof(previa, indicador("09-08-2026", "17.1092")),
    sidof(previa, indicador("20-08-2026", "16.9593")), sidof(indicador("21-08-2026", "16.9583")),
    sidof(indicador("19/08/2026", "17.0638")),
  ]) assertEquals(publicacionUsd(mal, fecha), null);
  for (const valor of [null, "N/E", "", "0", "17.06381", "17,06", "5e1", "-5", "99", 17.0638]) {
    assertEquals(publicacionUsd(sidof(indicador("18-08-2026", "17.0245"), { ...previa, valor }), fecha), null);
  }
  assertEquals(publicacionUsd(sidof(indicador("31-02-2026", "17.1")), "2026-03-05"), null);
  assertEquals(publicacionUsd(sidof(indicador("28-02-2026", "17.1")), "2026-02-29"), null);
  assertEquals(filaFechaIso("29/02/2024"), "2024-02-29");
  assertEquals(filaFechaIso("29/02/2026"), null);
});

Deno.test("SIE sólo coteja la liquidación exacta, no puede aportar una publicación", () => {
  const fix = sie([{ fecha: "19/08/2026", dato: "16.9593" }], "SF43718");
  assertEquals(extraerPublicacionDof(fix, fecha).tc, null);
  for (const mal of [
    null, {}, fix, sie([liquidacion], "SF43718"), sie([{ ...liquidacion, dato: "16.9593" }]),
    sie([{ ...liquidacion, fecha: "19/08/2026" }]), sie([liquidacion, liquidacion]),
    sie([{ ...liquidacion, dato: "" }]),
  ]) assertEquals(cotejarLiquidacion(mal, fecha, esperado.tc), false);
  for (const bueno of [undefined, sie([]), sie([{ ...liquidacion, dato: "N/E" }]), sie([liquidacion])]) {
    assertEquals(cotejarLiquidacion(bueno, fecha, esperado.tc), true);
  }
});

async function simular(fetchDoble: typeof fetch, probar: () => Promise<void>) {
  const original = globalThis.fetch;
  globalThis.fetch = fetchDoble;
  try {
    await probar();
  } finally {
    globalThis.fetch = original;
  }
}

Deno.test("USD separa el día civil mexicano del UTC, publicación y liquidación. Sólo Banxico recibe Bmx-Token", async () => {
  const peticiones: [string, boolean, string | undefined][] = [];
  await simular((url, opts) => {
    const ruta = String(url);
    peticiones.push([ruta, new Headers(opts?.headers).has("Bmx-Token"), opts?.redirect]);
    return Promise.resolve(Response.json(ruta.includes("sidof.") ? sidof(previa) : sie([liquidacion])));
  }, async () => {
    assertEquals(await fetchUsdDof("test", undefined, pago), esperado);
    assertEquals(peticiones, [
      ["https://sidof.segob.gob.mx/dof/sidof/indicadores/158/10-08-2026/19-08-2026", false, "error"],
      ["https://www.banxico.org.mx/SieAPIRest/service/v1/series/SF60653/datos/2026-08-20/2026-08-20", true, "error"],
    ]);
  });
});

Deno.test("Ausencia de SIE permite SIDOF. Nunca se estima el euro ni se acepta una discrepancia", async () => {
  let solicitudes = 0;
  await simular((url) => {
    solicitudes++;
    if (String(url).includes("sidof.")) return Promise.resolve(Response.json(sidof(previa)));
    return Promise.resolve(new Response("error", { status: 503 }));
  }, async () => {
    assertEquals(await fetchUsdDof(undefined, undefined, pago), esperado);
    assertEquals(await fetchEurBanxico(undefined, undefined, pago, true), null);
    assertEquals(solicitudes, 1);
    assertEquals(await fetchUsdDof("test", undefined, pago), esperado);
  });
  await simular((url) => Promise.resolve(Response.json(String(url).includes("sidof.")
    ? sidof(previa) : sie([{ ...liquidacion, dato: "16.9593" }]))), async () => {
    assertEquals(await fetchUsdDof("test", undefined, pago), { tc: null });
  });
});

Deno.test("No se publica USD con SIDOF caído, cuerpo no válido o solicitud cancelada", async () => {
  await simular((url) => Promise.resolve(String(url).includes("sidof.")
    ? new Response("no disponible", { status: 503 }) : Response.json(sie([liquidacion]))), async () => {
    await assertRejects(() => fetchUsdDof("test", undefined, pago), Error, "SIDOF USD 503");
  });
  await simular(() => Promise.resolve(new Response("html")), async () => {
    await assertRejects(() => fetchUsdDof(undefined, undefined, pago), SyntaxError);
  });
  await assertRejects(() => fetchUsdDof("test", AbortSignal.abort(), pago), DOMException);
});

Deno.test("EUR conserva SF46410 como referencia independiente y no acepta datos de otra divisa", async () => {
  const datos = [{ fecha: "19/08/2026", dato: "20.54" }, { fecha: "20/08/2026", dato: "21.26" }];
  await simular(() => Promise.resolve(Response.json(sie(datos, "SF46410"))), async () => {
    assertEquals(await fetchEurBanxico("test", undefined, pago, false), 20.54);
    assertEquals(await fetchEurBanxico("test", undefined, pago, true), 21.26);
  });
  await simular(() => Promise.resolve(Response.json(sie(datos))), async () => {
    assertEquals(await fetchEurBanxico("test", undefined, pago, false), null);
    assertEquals(await fetchEurBanxico("test", undefined, pago, true), null);
  });
});
