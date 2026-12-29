// node e2e/traspasos-historicos/run.mjs
import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { prepararRevision } from "../fixtures/revisionBancaria.mjs";

const { browser, abrir } = await prepararRevision(import.meta.url, [
  "BandejaEvidencia.tsx", "TablaEvidencia.tsx", "FiltrosEvidencia.tsx", "hooks/useNavegacionBancaria.ts",
  "TraspasoHistorico.tsx", "DecisionTraspasoHistorico.tsx", "ResumenTraspasoHistorico.tsx",
  "hooks/useTraspasoHistorico.ts", "services/traspasoHistorico.ts", "domain/traspasoHistorico.ts",
]);
const motivo = "Se cotejaron ambos estados de cuenta para el traspaso histórico";
const referencia = "0000000001.0177.01";
const escenarios = [
  ["manual", false, 1100], ["manual", false, 375], ["aprobar", true, 375], ["aprobar", true, 1280],
  ["rechazar", true, 390], ["desactualizada", true, 375], ["ajena", true, 1100], ["cambio", true, 1100],
  ["ambiguo", false, 375], ["cerrado", false, 1100], ["saldos", true, 375], ["sustituir", true, 1100],
  ["pendientes", false, 1280],
];

function sinDesborde(page) {
  return expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
}

async function comprobarResumen(panel, negativos) {
  const tc = negativos ? "17.125" : "17.00";
  const entrada = negativos ? "MXN 1,712.50" : "MXN 1,700.00";
  const texto = (await panel.innerText()).replace(/\s+/g, " ");
  for (const dato of ["17/08/2026", referencia, "USD 100.00", entrada, "Tipo de cambio implícito", "MXN por USD"]) {
    assert.equal(texto.split(dato).length - 1, 1, "Se esperaba una sola aparición de " + dato);
  }
  assert.ok(texto.includes(tc + " MXN por USD"), texto);
  const salida = panel.locator("dl > div").filter({ hasText: "Salida · Banco USD" });
  const destino = panel.locator("dl > div").filter({ hasText: "Entrada · Banco MXN" });
  await expect(salida).toContainText("USD 100.00");
  await expect(destino).toContainText(entrada);
  await expect(salida).toContainText("Saldo actual · USD " + (negativos ? "40.00" : "500.00"));
  await expect(salida).toContainText("Tras registrar · USD " + (negativos ? "-60.00" : "400.00"));
  await expect(destino).toContainText("Saldo actual · MXN " + (negativos ? "-2,000.00" : "200.00"));
  await expect(destino).toContainText("Tras registrar · MXN " + (negativos ? "-287.50" : "1,900.00"));
  await expect(panel.getByText("Sin vincular", { exact: true })).toHaveCount(2);
  if (negativos) {
    assert.ok(!texto.includes("El saldo del auxiliar quedará negativo"));
    await expect(salida.getByText("Quedará en negativo")).toBeVisible();
    await expect(destino.getByText("Seguirá en negativo")).toBeVisible();
  } else {
    await expect(panel.getByText(/en negativo/)).toHaveCount(0);
  }
}

async function comprobarMotivo(campo, verificado, confirmar, valor) {
  await campo.fill("Prueba breve");
  await verificado.click();
  await expect(confirmar).toBeDisabled();
  await campo.fill(valor);
  await expect(verificado).not.toBeChecked();
  await expect(confirmar).toBeDisabled();
}

async function comprobarAcuse(panel, revertido) {
  const estado = revertido ? "Traspaso revertido" : "Traspaso registrado";
  const folio = panel.getByRole("status").filter({ hasText: /TR-QA-001/ });
  await expect(folio).toBeVisible();
  await expect(folio).toBeInViewport();
  const texto = await panel.innerText();
  assert.ok(texto.indexOf("TR-QA-001") < texto.indexOf(referencia), texto);
  for (const dato of [estado, "TR-QA-001", "Volver a movimientos"]) {
    assert.ok(texto.includes(dato) && texto.indexOf(dato) < texto.indexOf("Ver soporte e historial"), texto);
  }
  const soporte = panel.locator("details").filter({ has: panel.page().locator("summary", { hasText: "Ver soporte e historial" }) });
  await expect(soporte).toHaveJSProperty("open", false);
  const links = panel.getByRole("link", { name: /Ver línea de Banco/ });
  await expect(links).toHaveCount(2);
  await expect(panel.getByRole("button", { name: "Descargar original" })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Revisar reversión" })).toHaveCount(0);
  await soporte.locator("summary").click();
  await expect(soporte.getByRole("button", { name: "Descargar original" })).toBeVisible();
  await expect(panel.getByText("Pendiente de vincular · USD " + (revertido ? "100.00" : "0.00"))).toBeVisible();
  await expect(panel.getByText("Pendiente de vincular · MXN " + (revertido ? "1,700.00" : "0.00"))).toBeVisible();
  return links;
}

async function probar(page, caso, mcp, params, ancho) {
  const panel = page.locator("[data-lc-detail]");
  const boton = name => panel.getByRole("button", { name, exact: true });
  const texto = name => expect(panel.getByText(name)).toBeVisible();
  const llamadas = lista => expect(page.locator("body")).toHaveAttribute("data-acciones", lista);
  const revisar = boton("Revisar traspaso");
  const autorizar = boton("Autorizar traspaso histórico");
  const rechazar = boton("Rechazar propuesta");
  const confirmar = mcp ? autorizar : boton("Registrar y vincular");
  const verificado = panel.getByRole("checkbox", { name: /Verifiqué ambas cuentas/ });
  await llamadas(mcp ? "propuesta" : "pares");
  const bloqueos = {
    desactualizada: /La propuesta venció/, ajena: /corresponde a otra cuenta/,
    ambiguo: /Hay más de una coincidencia/, cerrado: /Relacionar las líneas conserva/,
  };
  if (bloqueos[caso]) {
    await texto(bloqueos[caso]);
    for (const b of [revisar, confirmar, rechazar]) await expect(b).toHaveCount(0);
    return;
  }
  const buscar = page.getByLabel("Buscar en el estado bancario");
  const fila = page.getByRole("button", { name: /Detalle del .*0000000001\.0177\.01/ });
  const otra = page.getByRole("button", { name: /Detalle del .*COBRO-QA/ });
  const filtrar = ancho >= 1100 && caso === "aprobar";
  const pendientes = caso === "pendientes";
  const filtro = page.getByRole("combobox", { name: "Estado", exact: true });
  if (pendientes) {
    await filtro.click();
    await page.getByRole("option", { name: "Pendiente", exact: true }).click();
    await expect(panel).toHaveCount(0);
    await fila.click();
    await llamadas("pares,pares");
  }
  if (filtrar) {
    await expect(otra).toBeVisible();
    await buscar.fill("0177");
    await expect(otra).toHaveCount(0);
    await expect(fila).toBeVisible();
  }
  if (!mcp) {
    await revisar.click();
    await llamadas(pendientes ? "pares,pares,vista" : "pares,vista");
    await comprobarMotivo(panel.getByLabel("Motivo del registro"), verificado, confirmar, motivo);
  } else {
    await texto(new RegExp(motivo));
    await expect(panel.getByLabel("Motivo del registro")).toHaveCount(0);
  }
  await comprobarResumen(panel, caso === "saldos");
  await sinDesborde(page);
  await expect(confirmar).toBeDisabled();
  if (caso === "rechazar") {
    await rechazar.click();
    await llamadas("propuesta");
    await boton("Confirmar rechazo").click();
    await texto(/Propuesta rechazada/);
    await llamadas("propuesta,rechazar,propuesta");
    await expect(autorizar).toHaveCount(0);
    return;
  }
  if (caso === "sustituir") {
    await verificado.click();
    await expect(confirmar).toBeEnabled();
    await page.getByRole("link", { name: "Abrir otra propuesta del ensayo" }).click();
    await llamadas("propuesta,propuesta");
    await texto(/Revisión distinta de las mismas dos líneas/);
    await expect(verificado).not.toBeChecked();
    await expect(confirmar).toBeDisabled();
  }
  await verificado.click();
  await confirmar.click();
  if (caso === "cambio") {
    await texto(/La propuesta cambió o venció/);
    await llamadas("propuesta,aprobar");
    await expect(panel.getByText(/TR-QA-001/)).toHaveCount(0);
    return;
  }
  const registro = (caso === "sustituir" ? "propuesta," : "") +
    (mcp ? "propuesta,aprobar,propuesta,detalle" : "pares,vista,registrar,pares,detalle");
  // Al cambiar versionLinea, la nueva consulta puede coincidir con la invalidación de la anterior.
  await llamadas(pendientes ? /^pares,pares,vista,registrar,pares,detalle(,pares,detalle)?$/ : registro);
  const links = await comprobarAcuse(panel, false);
  await expect(confirmar).toHaveCount(0);
  const url = "/tesoreria/conciliacion?cuenta=" + params.get("cuenta") + "&mes=2026-08&linea=" + params.get("linea");
  await expect(links.nth(mcp ? 1 : 0)).toHaveAttribute("href", url);
  await sinDesborde(page);
  if (caso === "manual") {
    await boton("Revisar reversión").click();
    const revertir = boton("Confirmar reversión conjunta");
    const efecto = panel.getByRole("checkbox", { name: /Verifiqué el efecto/ });
    await panel.getByLabel("Motivo de la reversión").fill("Se descarta esta operación");
    await efecto.click();
    await boton("Conservar traspaso").click();
    await llamadas(registro);
    await comprobarAcuse(panel, false);
    await boton("Revisar reversión").click();
    await expect(efecto).not.toBeChecked();
    await expect(panel.getByLabel("Motivo de la reversión")).toHaveValue("");
    await comprobarMotivo(panel.getByLabel("Motivo de la reversión"), efecto, revertir, "Se revierte el registro completo por una duplicidad");
    await llamadas(registro);
    await efecto.click();
    await revertir.click();
    await llamadas(registro + ",revertir,pares,detalle");
    await comprobarAcuse(panel, true);
    await expect(boton("Revisar reversión")).toHaveCount(0);
  }
  await boton("Volver a movimientos").click();
  await expect(panel).toHaveCount(0);
  if (pendientes) {
    await expect(page.locator("[data-lc-list]")).toBeFocused();
    await expect(filtro).toHaveText("Pendiente");
    await expect(fila).toHaveCount(0);
    await expect(otra).toBeVisible();
  } else {
    await expect(fila).toBeFocused();
  }
  if (filtrar) {
    await expect(buscar).toHaveValue("0177");
    await expect(otra).toHaveCount(0);
    await buscar.clear();
    await expect(otra).toBeVisible();
  }
}

try {
  for (const [caso, mcp, ancho] of escenarios) {
    const params = new URLSearchParams({ cuenta: crypto.randomUUID(), mes: "2026-08", linea: crypto.randomUUID() });
    if (mcp) params.set("fx", crypto.randomUUID());
    params.set("ensayo", caso);
    const { page, errores } = await abrir(params, ancho);
    await probar(page, caso, mcp, params, ancho);
    assert.equal(await page.locator("body").getAttribute("data-invalida"), null);
    await sinDesborde(page);
    assert.deepEqual(errores, []);
    console.log("Traspaso histórico · " + caso + " · " + ancho + " px");
    await page.close();
  }
} finally {
  await browser.close();
}
