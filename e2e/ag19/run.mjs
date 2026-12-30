// node e2e/ag19/run.mjs — banco en memoria, sin credenciales ni red.
import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { prepararRevision } from "../fixtures/revisionBancaria.mjs";

const { browser, abrir } = await prepararRevision(import.meta.url, [
  "BandejaEvidencia.tsx", "components/DistribuirEvidencia.tsx", "components/ListaDistribucion.tsx",
  "components/ag19/EditorAg19.tsx", "hooks/useCobroAg19.ts", "services/ag19.ts",
], { probarReparto: true });

const bloqueos = {
  ajena: "La información cambió o la propuesta venció",
  vencida: "La propuesta venció",
  bloqueo: "Existe otra aplicación de la factura.",
  cerrado: "La línea o el apunte cambiaron",
};

async function probar(page, caso, mcp) {
  const boton = name => page.getByRole("button", { name, exact: true });
  const panel = page.locator("[data-cobro-erp]");
  const acciones = () => page.locator("body").getAttribute("data-acciones");
  const ignorado = caso === "ignorado" || caso === "vinculado";
  if (caso === "empresa" || caso === "lectura") {
    await expect(boton("Ver otras fechas (22)")).toBeVisible();
    await expect(boton("Cobro del ERP anterior")).toHaveCount(0);
    assert.equal(await acciones(), null);
    return;
  }
  if (!mcp) {
    if (ignorado) {
      await boton("Ignorado · Revisar motivo").click();
      await expect(page.getByText("Ya incluido en el saldo del auxiliar")).toBeVisible();
      await expect(boton("Cobro del ERP anterior")).toHaveCount(0);
      await expect(boton("Crear movimiento manual")).toHaveCount(0);
      if (caso === "vinculado") {
        await expect(boton("Revisar reactivación y vínculo")).toHaveCount(0);
        assert.equal(await acciones(), null);
        return;
      }
      await boton("Revisar reactivación y vínculo").click();
      await expect(panel).toContainText("Motivo anterior · Revisión manual previa");
    } else {
      if (caso === "manual") {
        await expect(page.getByText(/0 de 22 apuntes/)).toBeVisible();
        await boton("Ver otras fechas (22)").click();
        await expect(page.getByText(/22 de 22 apuntes/)).toBeVisible();
        await boton("Ocultar otros apuntes").click();
        await boton("Cobro del ERP anterior").click();
      } else {
        await expect(boton("Crear movimiento manual")).toHaveCount(0);
        await boton("Revisar cobro del ERP anterior con este apunte").click();
      }
      await page.getByRole("searchbox", { name: "Buscar cliente del depósito" }).fill("sintético");
      await boton("Cliente sintético de ensayo").click();
      await expect(panel).not.toContainText("descartar.pdf");
      for (const name of ["937.xml", "939.xml", "940.xml"]) await panel.getByRole("checkbox", { name }).click();
      await page.getByLabel("Tipo de cambio del cobro").fill("17");
    }
    await expect(boton("Preparar propuesta")).toBeDisabled();
    await page.getByLabel("Motivo y referencia del soporte").fill("Justificación de pago completa");
    await boton("Preparar propuesta").click();
  }
  if (bloqueos[caso]) {
    await expect(panel).toContainText(bloqueos[caso]);
    await expect(panel.locator("input[type=file]")).toHaveCount(0);
    assert.equal(await acciones(), "leer");
    return;
  }
  const autorizar = boton(ignorado ? "Reactivar y vincular apunte" : "Autorizar cobro histórico");
  await expect(autorizar).toBeDisabled();
  await expect(panel).toContainText("Saldo al 31 de agosto");
  if (!ignorado) {
    await expect(panel).toContainText("Diferencia USD 20.00 de IVA");
    await expect(panel).toContainText("Se recuperará la ficha histórica");
    await expect(panel).toContainText("Coincide con el XML");
    await expect(panel).toContainText("Total de XML USD 37,890.00");
  }
  if (ignorado || caso === "reusar") {
    await expect(panel).toContainText("Referencias distintas");
    await expect(panel).toContainText("sin aumentar el auxiliar");
  }
  if (ignorado) {
    await expect(panel).toContainText("Concepto original · Abono previo en el auxiliar");
    await expect(panel).toContainText("Motivo anterior · Revisión manual previa");
  }
  const pdf = panel.getByLabel(/Aviso del ordenante y desglose/);
  await pdf.setInputFiles({ name: "aviso.txt", mimeType: "text/plain", buffer: Buffer.from("Ejemplo") });
  await expect(panel).toContainText("Elige un PDF con contenido");
  await pdf.setInputFiles({ name: "aviso.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\nEnsayo\n%%EOF") });
  const ordenante = panel.getByRole("checkbox", { name: /Verifiqué el ordenante/ });
  await ordenante.click();
  if (!ignorado) {
    await expect(autorizar).toBeDisabled();
    await panel.getByRole("checkbox", { name: /Comprobé identidad/ }).click();
  }
  await expect(autorizar).toBeEnabled();
  assert.equal(await acciones(), mcp ? "leer" : "preparar");
  if (caso === "sustituir") {
    await page.getByRole("link", { name: "Abrir otra propuesta del ensayo" }).click();
    await boton("Salir sin guardar").click();
    await expect(panel).toContainText("Segunda revisión");
    await expect(autorizar).toBeDisabled();
    await expect(ordenante).not.toBeChecked();
    assert.equal(await acciones(), "leer,leer");
    return;
  }
  await autorizar.click();
  if (caso === "cambio") {
    await expect(panel).toContainText("La información cambió o la propuesta venció");
  } else {
    await expect(panel).toContainText("Abono documentado");
    await expect(autorizar).toHaveCount(0);
    if (!mcp) await expect(page.getByText("Depósito con expediente · Requiere revisión integral")).toBeVisible();
    await panel.getByText("Ver aplicaciones y aviso").click();
    if (ignorado) await expect(panel).toContainText("Motivo anterior · Revisión manual previa");
    const [archivo] = await Promise.all([page.waitForEvent("download"), boton("Descargar aviso").click()]);
    assert.equal(archivo.suggestedFilename(), "aviso-de-deposito.pdf");
  }
  assert.equal((await acciones()).split(",").filter(x => x === "confirmar").length, 1);
}

try {
  for (const [caso, ancho, mcp] of [
    ["manual", 1280, false], ["manual", 390, false], ["ignorado", 390, false], ["ignorado", 1280, true],
    ["reusar", 390, false], ["mcp", 1280, true], ["mcp", 390, true], ["vencida", 390, true],
    ["ajena", 1280, true], ["empresa", 390, false], ["lectura", 1280, false], ["vinculado", 390, false],
    ["cambio", 1280, true], ["sustituir", 390, true], ["bloqueo", 1280, true], ["cerrado", 390, true],
  ]) {
    const params = new URLSearchParams({ cuenta: crypto.randomUUID(), linea: crypto.randomUUID(), mes: "2026-08", ensayo: caso });
    if (mcp) params.set("ag19", crypto.randomUUID());
    const { page, errores } = await abrir(params, ancho);
    try {
      await probar(page, caso, mcp);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
      assert.equal(await page.locator("body").getAttribute("data-invalida"), null);
      assert.deepEqual(errores, []);
      console.log("AG19 ·", caso, ancho, "px");
    } catch (error) {
      console.error(caso, errores, await page.locator("body").innerText());
      throw error;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
