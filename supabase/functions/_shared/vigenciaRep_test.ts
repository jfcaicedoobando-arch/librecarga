import { assert, assertEquals, assertMatch } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { SAT_ENDPOINT } from "./satConsulta.ts";
import { consultarVigenciaRep, vigenciaNoVerificable } from "./vigenciaRep.ts";

const original = "aa000000-0000-4000-8000-000000000001";
const entrada = { original, emisor: "aaa010101aaa", receptor: "BBB010101BBB", ambiente: "live" };
const noVerificable = vigenciaNoVerificable(original);
const exito = "S - Comprobante obtenido satisfactoriamente.";
const encabezado = '<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>' +
  '<ConsultaResponse xmlns="http://tempuri.org/"><ConsultaResult xmlns:a="urn:sat" xmlns:i="http://www.w3.org/2001/XMLSchema-instance">';
const pie = "</ConsultaResult></ConsultaResponse></s:Body></s:Envelope>";
function sobre(estado = "Vigente", permite = "Cancelable sin aceptación", solicitud = "", codigo = exito) {
  return encabezado + "<a:CodigoEstatus>" + codigo + "</a:CodigoEstatus>" +
    "<a:EsCancelable>" + permite + "</a:EsCancelable><a:Estado>" + estado + "</a:Estado>" +
    (solicitud ? "<a:EstatusCancelacion>" + solicitud + "</a:EstatusCancelacion>" : "<a:EstatusCancelacion/>") +
    "<a:ValidacionEFOS>200</a:ValidacionEFOS>" + pie;
}

async function simular(respuestas: (string | Response | Error)[], args = entrada) {
  const anterior = globalThis.fetch;
  const llamadas: { url: string; init?: RequestInit }[] = [];
  globalThis.fetch = (url, init) => {
    const respuesta = respuestas[llamadas.length];
    llamadas.push({ url: String(url), init });
    if (respuesta instanceof Error) return Promise.reject(respuesta);
    return Promise.resolve(typeof respuesta === "string" ? new Response(respuesta) : respuesta);
  };
  try {
    const resultado = await consultarVigenciaRep(args);
    assertEquals(llamadas.length, respuestas.length);
    return { resultado, llamadas };
  } finally {
    globalThis.fetch = anterior;
  }
}

Deno.test("REP: una consulta SAT por el UUID original y el total del CFDI P en cero", async () => {
  const { resultado, llamadas: [{ url, init }] } = await simular([sobre()]);
  assertEquals(url, SAT_ENDPOINT);
  assertEquals(init?.method, "POST");
  assertEquals(init?.redirect, "error");
  assertEquals(new Headers(init?.headers).get("SOAPAction"), "http://tempuri.org/IConsultaCFDIService/Consulta");
  assert(String(init?.body).includes("?re=AAA010101AAA&amp;rr=BBB010101BBB&amp;tt=0.0&amp;id=" + original.toUpperCase()));
  assertMatch(resultado.consultadoEl ?? "", /^\d{4}-.*Z$/);
  assertEquals(resultado, { original, fuente: "SAT", estado: "Vigente", cancelabilidad: "Cancelable sin aceptación",
    estatusCancelacion: null, consultadoEl: resultado.consultadoEl });
});

Deno.test("REP: distingue una solicitud en curso, un rechazo, la cancelabilidad y un comprobante cancelado", async () => {
  const enCurso = await simular([sobre("Vigente", "Cancelable con aceptaci&#243;n", "En Proceso")]);
  assertEquals(enCurso.resultado.estado, "Vigente");
  assertEquals(enCurso.resultado.cancelabilidad, "Cancelable con aceptación");
  assertEquals(enCurso.resultado.estatusCancelacion, "En proceso");
  const rechazo = await simular([sobre("Vigente", "No cancelable", "Solicitud rechazada")]);
  assertEquals(rechazo.resultado.cancelabilidad, "No cancelable");
  assertEquals(rechazo.resultado.estatusCancelacion, "Solicitud rechazada");
  for (const estado of ["Cancelado sin aceptación", "Cancelado con aceptación", "Plazo vencido", "Cancelado por plazo vencido"]) {
    const { resultado } = await simular([sobre("Cancelado", "No cancelable", estado)]);
    assertEquals(resultado.estado, "Cancelado");
    assertEquals(resultado.estatusCancelacion, estado);
    assertEquals(resultado.cancelabilidad, "No cancelable");
  }
});

Deno.test("REP: N 602 no encontrado difiere de N 601 expresión inválida", async () => {
  const invalida = sobre("No Encontrado", "", "", "N - 601: La expresión impresa proporcionada no es válida.");
  const ausente = sobre("No Encontrado", "", "", "N - 602: Comprobante no encontrado.");
  assertEquals((await simular([invalida])).resultado, noVerificable);
  const { resultado } = await simular([ausente]);
  assertEquals(resultado.estado, "No encontrado");
  assert(resultado.consultadoEl);
  const { llamadas, resultado: r } = await simular([invalida, sobre()], { ...entrada, emisor: "AL&amp;0807074L5" });
  assertEquals(r.estado, "Vigente");
  assert(String(llamadas[0].init?.body).includes("AL&amp;0807074L5"));
  assert(String(llamadas[1].init?.body).includes("AL&amp;amp;0807074L5"));
  assert(llamadas[0].init?.signal === llamadas[1].init?.signal);
});

Deno.test("REP: pruebas y datos inválidos nunca se envían al SAT", async () => {
  const sandbox = await simular([], { ...entrada, ambiente: "sandbox" });
  assertEquals(sandbox.resultado, { ...noVerificable, estado: "Pruebas" });
  for (const cambios of [{ ambiente: "" }, { receptor: "X" }, { emisor: "AAA010101AAA&tt=2" },
    { original: "INVÁLIDO" }, { original: "00000000-0000-0000-0000-000000000000" }]) {
    const { resultado } = await simular([], { ...entrada, ...cambios });
    assertEquals(resultado, vigenciaNoVerificable(cambios.original ?? original));
  }
});

Deno.test("REP: fallos de red, tiempo agotado, datos contradictorios o arbitrarios nunca confirman vigencia", async () => {
  for (const cuerpo of [
    new Error("RFC reservado"), new DOMException("Agotado", "AbortError"), new Response(sobre(), { status: 503 }),
    sobre().slice(0, -3), sobre("No vigente"), sobre("Vigente", "", "", "N - 602: Comprobante no encontrado."),
    sobre("Vigente", "No cancelable", "Cancelado con aceptación"), sobre("Vigente", "", "Detalle interno"),
    sobre("Vigente", "Contenido desconocido"), sobre().replace("<a:Estado>", '<a:Estado i:nil="true">'),
    " ".repeat(32_769) + sobre(),
    sobre().replace("<a:Estado>", "<a:Estado>Cancelado</a:Estado><a:Estado>"),
    sobre().replace("<a:Estado>", "<a:Estado></a:Estado><a:Estado>"),
    sobre().replace("<s:Body>", "<s:Body><s:Fault/>"), "<!--" + sobre() + "-->", sobre().repeat(2),
  ]) {
    assertEquals((await simular([cuerpo])).resultado, noVerificable);
  }
  const { resultado } = await simular([sobre("Vigente", "")
    .replace("<a:EstatusCancelacion/>", '<a:EstatusCancelacion i:nil="true" />')]);
  assertEquals(resultado.estado, "Vigente");
  assertEquals(resultado.cancelabilidad, null);
  assertEquals(resultado.estatusCancelacion, null);
});
