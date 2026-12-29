/**
 * Cron tc-dof-diario con respuestas simuladas del SIDOF, SIE y PostgREST.
 */
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { extraerPublicacionDof, formatFechaBanxico, isoDiaMexico } from "../_shared/banxicoDof.ts";

type Handler = (req: Request) => Promise<Response>;
let handler: Handler;
async function cargarCron() {
  const serve = Deno.serve;
  (Deno as { serve: unknown }).serve = (h: Handler) => { handler = h; };
  try {
    return await import("./index.ts");
  } finally {
    Deno.serve = serve;
  }
}
const { checkCronSecret, fechasObjetivo, normalizarDias, construirRegistro } = await cargarCron();

Deno.test("checkCronSecret exige coincidencia exacta", () => {
  assertEquals(checkCronSecret("abc", "abc"), true);
  assertEquals(checkCronSecret("abc", "otro"), false);
  assertEquals(checkCronSecret(undefined, null), false);
  assertEquals(checkCronSecret("", ""), false);
});

Deno.test("normalizarDias acota entre 1 y 90", () => {
  assertEquals(normalizarDias(undefined), 1);
  assertEquals(normalizarDias(0), 1);
  assertEquals(normalizarDias(-5), 1);
  assertEquals(normalizarDias("30"), 30);
  assertEquals(normalizarDias(1000), 90);
  assertEquals(normalizarDias(7.9), 7);
});

Deno.test("fechasObjetivo devuelve N días hacia atrás desde hoy", () => {
  const hoy = new Date("2026-07-29T12:00:00Z");
  const fechas = fechasObjetivo(hoy, 3).map(formatFechaBanxico);
  assertEquals(fechas, ["2026-07-29", "2026-07-28", "2026-07-27"]);
});

Deno.test("extraerPublicacionDof toma el día hábil anterior y reporta su fecha", () => {
  const data = {
    bmx: {
      series: [{
        datos: [
          { fecha: "24/07/2026", dato: "17.40" },
          { fecha: "28/07/2026", dato: "17.4342" },
          { fecha: "29/07/2026", dato: "17.50" }, // La publicación del día aún no aplica.
        ],
      }],
    },
  };
  const r = extraerPublicacionDof(data, "2026-07-29");
  assertEquals(r.tc, 17.4342);
  assertEquals(r.fechaAplicada, "2026-07-28");
});

Deno.test("extraerPublicacionDof ignora N/E y datos vacíos", () => {
  const data = {
    bmx: { series: [{ datos: [{ fecha: "27/07/2026", dato: "17.10" }, { fecha: "28/07/2026", dato: "N/E" }] }] },
  };
  assertEquals(extraerPublicacionDof(data, "2026-07-29").tc, 17.1);
  assertEquals(extraerPublicacionDof({ bmx: { series: [{ datos: [] }] } }, "2026-07-29").tc, null);
});

Deno.test("isoDiaMexico: fechasObjetivo se etiquetan con el día civil MX", () => {
  // 2026-07-08 04:00 UTC = 2026-07-07 22:00 CST: el cron nocturno registra
  // el TC del 07 con fecha "2026-07-07", no con la fecha UTC del 08.
  const fechas = fechasObjetivo(new Date("2026-07-08T04:00:00Z"), 2).map(isoDiaMexico);
  assertEquals(fechas, ["2026-07-07", "2026-07-06"]);
});

function publicacion(fecha: string) {
  return Response.json({
    messageCode: 200, response: "OK", TotalIndicadores: 1,
    ListaIndicadores: [{ codTipoIndicador: 158, codIndicador: 39671, fecha, valor: "17.0638" }],
  });
}

type Registro = NonNullable<Awaited<ReturnType<typeof construirRegistro>>>;

async function ejecutarCron(dias: number, conservar: number, secreto = "cron-test", sinDatos = false) {
  const entorno: Record<string, string | undefined> = {
    CRON_SECRET: "cron-test", SUPABASE_URL: "https://db.test", SUPABASE_SERVICE_ROLE_KEY: "db-test",
  };
  const get = Deno.env.get;
  const fetchOriginal = globalThis.fetch;
  const lotes: Registro[][] = [];
  const consultas: URL[] = [];
  Deno.env.get = (clave) => entorno[clave];
  globalThis.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.href === "https://db.test/rest/v1/app_logs") return Promise.resolve(new Response(null, { status: 201 }));
    consultas.push(url);
    if (url.hostname === "sidof.segob.gob.mx") {
      return Promise.resolve(sinDatos ? Response.json({}) : publicacion(url.pathname.split("/").at(-1)!));
    }
    if (url.origin !== "https://db.test" || url.pathname !== "/rest/v1/tipos_cambio_dof") {
      throw new Error("Ruta inesperada");
    }
    const filas: Registro[] = JSON.parse(String(init?.body));
    lotes.push(filas);
    // Un ajuste manual no se devuelve en la respuesta al upsert.
    return Promise.resolve(Response.json(filas.slice(conservar).map(({ fecha }) => ({ fecha }))));
  };
  try {
    const respuesta = await handler(new Request("https://cron.test/", {
      method: "POST", headers: { "X-Cron-Secret": secreto }, body: JSON.stringify({ dias }),
    }));
    return { status: respuesta.status, body: await respuesta.json(), consultas, lotes };
  } finally {
    // El logger envía app_logs sin bloquear la respuesta del cron.
    await new Promise((resolve) => setTimeout(resolve, 0));
    globalThis.fetch = fetchOriginal;
    Deno.env.get = get;
  }
}

Deno.test("Cron rechaza llamadas no autorizadas antes de consultar o escribir", async () => {
  const r = await ejecutarCron(1, 0, "incorrecto");
  assertEquals(r.status, 401);
  assertEquals(r.consultas, []);
});

Deno.test("Cron sin token SIE registra USD de SIDOF y cuenta sólo las fechas devueltas por lote", async () => {
  const r = await ejecutarCron(11, 1);
  assertEquals(r.status, 200);
  assertEquals(r.lotes.map((lote) => lote.length), [10, 1]);
  assertEquals(r.body, { ok: true, guardados: 9, protegidos: r.lotes.map((lote) => lote[0].fecha), omitidos: [] });
  assertEquals(r.consultas.length, 13);
  for (const url of r.consultas.filter((url) => url.hostname === "db.test")) {
    assertEquals(url.searchParams.get("select"), "fecha");
    assertEquals(url.searchParams.get("on_conflict"), "fecha");
  }
  for (const fila of r.lotes.flat()) {
    const anterior = new Date(Date.parse(fila.fecha) - 86_400_000);
    assertEquals(fila, {
      fecha: fila.fecha, fecha_publicacion_usd: formatFechaBanxico(anterior),
      fuente: "sidof_158", origen: "cron", usd_mxn: 17.0638, eur_mxn: null,
    });
  }
});

Deno.test("Cron distingue una fecha manual protegida de una publicación ausente", async () => {
  const manual = await ejecutarCron(1, 1);
  assertEquals(manual.status, 200);
  assertEquals(manual.body, { ok: true, guardados: 0, protegidos: [manual.lotes[0][0].fecha], omitidos: [] });
  const vacio = await ejecutarCron(1, 0, "cron-test", true);
  assertEquals(vacio.status, 502);
  assertEquals(vacio.body.omitidos.length, 1);
  assertEquals(vacio.lotes, []);
});

Deno.test("El plazo de SIE para EUR y liquidación no impide registrar la publicación válida en USD", async () => {
  const fetchOriginal = globalThis.fetch;
  const timeout = AbortSignal.timeout;
  const plazos: number[] = [];
  const ctrl = new AbortController();
  AbortSignal.timeout = (ms) => {
    plazos.push(ms);
    return AbortSignal.abort(new DOMException("Tiempo agotado", "TimeoutError"));
  };
  globalThis.fetch = (input, init) => {
    init?.signal?.throwIfAborted();
    if (!String(input).includes("sidof.")) throw new Error("SIE sin plazo");
    return Promise.resolve(publicacion("19-08-2026"));
  };
  try {
    const registro = await construirRegistro("sie-test", new Date("2026-08-21T04:00:00Z"), true, ctrl.signal);
    assertEquals(registro, {
      fecha: "2026-08-20", fecha_publicacion_usd: "2026-08-19", origen: "cron",
      fuente: "sidof_158", usd_mxn: 17.0638, eur_mxn: null,
    });
    assertEquals(plazos, [2500, 2500]);
    assertEquals(ctrl.signal.aborted, false);
  } finally {
    globalThis.fetch = fetchOriginal;
    AbortSignal.timeout = timeout;
  }
});
