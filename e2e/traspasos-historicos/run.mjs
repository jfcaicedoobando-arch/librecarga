// node e2e/traspasos-historicos/run.mjs
import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { prepararRevision } from "../fixtures/revisionBancaria.mjs";

const { browser, abrir } = await prepararRevision(import.meta.url, [
  "TraspasoHistorico.tsx", "DecisionTraspasoHistorico.tsx", "ResumenTraspasoHistorico.tsx",
  "hooks/useTraspasoHistorico.ts", "services/traspasoHistorico.ts", "domain/traspasoHistorico.ts",
]);
const motivo = "Se cotejaron ambos estados de cuenta para el traspaso histórico";
const escenarios = [
  ["manual", false, 1100], ["aprobar", true, 375], ["rechazar", true, 390],
  ["desactualizada", true, 375], ["ajena", true, 1100], ["cambio", true, 1100],
  ["ambiguo", false, 375], ["cerrado", false, 1100],
];

async function probar(page, caso, mcp, params) {
  const boton = name => page.getByRole("button", { name, exact: true });
  const texto = name => expect(page.getByText(name)).toBeVisible();
  const llamadas = lista => expect(page.locator("body")).toHaveAttribute("data-acciones", lista);
  const revisar = boton("Revisar traspaso");
  const autorizar = boton("Autorizar traspaso histórico");
  const rechazar = boton("Rechazar propuesta");
  const confirmar = mcp ? autorizar : boton("Registrar y vincular ambos movimientos");
  const verificado = page.getByRole("checkbox", { name: /Verifiqué ambas cuentas/ });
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
  if (!mcp) {
    await revisar.click();
    await llamadas("pares,vista");
    const razon = page.getByLabel("Motivo del registro");
    await razon.fill("Prueba breve");
    await verificado.click();
    await expect(confirmar).toBeDisabled();
    await razon.fill(motivo);
    await expect(verificado).not.toBeChecked();
  } else {
    await texto(new RegExp(motivo));
    await expect(page.getByLabel("Motivo del registro")).toHaveCount(0);
  }

  await texto("17.00000000 MXN por USD");
  await texto("USD 400.00");
  await texto("MXN 1,900.00");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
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
  await verificado.click();
  await confirmar.click();
  if (caso === "cambio") {
    await texto(/La propuesta cambió o venció/);
    await llamadas("propuesta,aprobar");
    await expect(page.getByText(/TR-QA-001/)).toHaveCount(0);
    return;
  }
  const registro = mcp ? "propuesta,aprobar,propuesta,detalle" : "pares,vista,registrar,pares,detalle";
  await llamadas(registro);
  await texto(/TR-QA-001 · Traspaso registrado/);
  await texto(/Pendiente de vincular · USD 0.00/);
  await texto(/Pendiente de vincular · MXN 0.00/);
  await expect(confirmar).toHaveCount(0);
  const links = page.getByRole("link", { name: /Ver línea de Banco/ });
  await expect(links).toHaveCount(2);
  const url = "/tesoreria/conciliacion?cuenta=" + params.get("cuenta") + "&mes=2026-08&linea=" + params.get("linea");
  await expect(links.nth(mcp ? 1 : 0)).toHaveAttribute("href", url);
  if (mcp) return;

  await boton("Revisar reversión").click();
  await page.getByLabel("Motivo de la reversión").fill("Se revierte el registro completo por una duplicidad");
  const revertir = boton("Confirmar reversión conjunta");
  await expect(revertir).toBeDisabled();
  await llamadas(registro);
  await page.getByRole("checkbox", { name: /Verifiqué el efecto/ }).click();
  await revertir.click();
  await llamadas(registro + ",revertir,pares,detalle");
  await texto(/TR-QA-001 · Traspaso revertido/);
  await texto(/Pendiente de vincular · USD 100.00/);
  await texto(/Pendiente de vincular · MXN 1,700.00/);
  await expect(boton("Revisar reversión")).toHaveCount(0);
}

try {
  for (const [caso, mcp, ancho] of escenarios) {
    const params = new URLSearchParams({ cuenta: crypto.randomUUID(), mes: "2026-08", linea: crypto.randomUUID() });
    if (mcp) params.set("fx", crypto.randomUUID());
    params.set("ensayo", caso);
    const { page, errores } = await abrir(params, ancho);
    await probar(page, caso, mcp, params);
    assert.equal(await page.locator("body").getAttribute("data-invalida"), null);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert.deepEqual(errores, []);
    console.log("Traspaso histórico · " + caso + " · " + ancho + " px");
    await page.close();
  }
} finally {
  await browser.close();
}
