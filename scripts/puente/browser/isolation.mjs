import assert from "node:assert/strict";
import { runLocal } from "./driver.mjs";
import { sql } from "../local-docker.mjs";

const path = "/integraciones/librecarga";
const disabled = "Esta integración no está disponible para la empresa seleccionada.";
const calls = (app) => app.api.filter(([, route]) => route.includes("/lc_") || route.includes("/librecarga"));
await runLocal(async (open) => {
  // Segundo cliente del mismo despacho, sin proveedor de integración.
  sql(
    "lp",
    `INSERT INTO public.companies(id,user_id,organization_id,name,rfc,regimen_fiscal,codigo_postal)
    SELECT 'pc_ui_independiente',user_id,organization_id,'Naviera Independiente','NIN010101AA1','601','64000'
    FROM public.companies WHERE id='pc_empresa_a' ON CONFLICT(id) DO NOTHING`,
  );
  const off = await open("lp", "lp-independiente", path, 390);
  await off.page.getByText(disabled).waitFor();
  assert.deepEqual(calls(off), []);
  await off.go("/polizas");
  await off.page.getByText("Caja chica 1", { exact: false }).first().waitFor();
  assert.deepEqual(calls(off), []);
  assert.deepEqual(off.errors, []);
  console.log("Móvil independiente. Acceso directo bloqueado y diario disponible, sin consultas al puente");
  await off.close();
  const app = await open("lp", "lp-owner", path);
  const page = app.page;
  try {
    await page.getByText("Propuestas contables", { exact: true }).waitFor();
    await page.getByRole("button", { name: /^Revisar UI-/ }).first().waitFor();
    await page.getByRole("button", { name: /Empresa cliente activa/ }).click();
    await page.getByRole("button", { name: "Cambiar a esta Empresa", exact: true }).click();
    await page.getByText(/He verificado y confirmo/).click();
    await page.getByRole("button", { name: "Confirmar y Abrir Empresa" }).click();
    await page.getByRole("button", { name: /Empresa cliente activa: Naviera Independiente/ }).waitFor();
    if (new URL(page.url()).pathname !== path) await app.go(path);
    await page.getByText(disabled).waitFor();
    assert.equal(await page.getByText("Propuestas contables", { exact: true }).count(), 0);
    assert.equal(await page.locator('a[href*="/integraciones/librecarga"]').count(), 0);
    assert.deepEqual(app.errors, []);
    console.log("Cambio de empresa en el mismo despacho. Se ocultan propuestas y navegación de A");
  } catch (e) {
    console.log((await page.locator("body").innerText()).slice(-540), app.errors, app.issues);
    throw e;
  }
});
