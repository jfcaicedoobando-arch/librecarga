import { expect, test, type Page, type Route } from "@playwright/test";

type Reply = (path: string, route: Route, params: URLSearchParams) => Promise<unknown> | unknown;
const origin = "http://127.0.0.1:8096";

async function open(page: Page, path: string, reply?: Reply) {
  await page.context().route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      await route.abort();
      throw Error("Salida bloqueada a " + url.origin);
    }
    if (!url.pathname.startsWith("/rest/v1/")) return route.continue();
    const result = await reply?.(url.pathname.slice("/rest/v1/".length), route, url.searchParams);
    if (result === undefined && route.request().method() !== "HEAD") {
      await route.abort();
      throw Error("Solicitud sin datos sintéticos " + url.pathname);
    }
    if (result !== undefined) await route.fulfill({ json: result });
  });
  await page.goto("/#" + path);
}

test.beforeEach(({ page }) => {
  page.on("pageerror", error => { throw error; });
});

test("cliente y proveedor: requisitos por crédito y origen, renovación de CSF", async ({ page }) => {
  await open(page, "/expedientes");
  await expect(page.getByText("1 documento(s) vencido(s)")).toBeVisible();
  await page.getByLabel("Crédito").check();
  await expect(page.getByText("Solicitud de crédito")).toBeVisible();
  await page.getByRole("button", { name: "Renovar Constancia de situación fiscal" }).click();
  await expect(page.getByText(/Vigente · vigente hasta/)).toBeVisible();
  await page.getByLabel("Extranjero").check();
  await expect(page.getByText("1 de 1 · 100%")).toBeVisible();
  await expect(page.getByText("Opinión de cumplimiento")).toHaveCount(0);
});

test("broker: evita alta incompleta y envía un único prospecto por RPC", async ({ page }) => {
  const requests: unknown[] = [];
  await open(page, "/broker", (path, route) => {
    if (path === "rpc/broker_alta_prospecto") {
      requests.push(route.request().postDataJSON());
      return "empresa-a";
    }
  });
  await page.getByRole("button", { name: "Alta de empresa" }).click();
  const save = page.getByRole("button", { name: "Registrar", exact: true });
  await expect(save).toBeDisabled();
  await page.getByLabel(/Nombre de la empresa/).fill(" Empresa Sur ");
  await page.getByLabel(/País/).fill("México");
  await page.getByRole("checkbox", { name: "Marítimo" }).click();
  await page.getByLabel("Nombre del contacto 1").fill("Contacto QA");
  await save.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(requests).toEqual([expect.objectContaining({ p_broker_id: "broker-a",
    p_empresa: expect.objectContaining({ nombre: "Empresa Sur", transporte: "Marítimo" }),
    p_contactos: [expect.objectContaining({ nombre: "Contacto QA" })] })]);
});

test("agente y costeo: la tarifa repetida produce una sola alta y vuelve como borrador", async ({ page }) => {
  const altas: Record<string, unknown>[] = [];
  await open(page, "/agente", (path, route) => {
    if (path === "rpc/crear_tarifa_con_recargos_rpc") {
      const { p_tarifa } = route.request().postDataJSON();
      altas.push(p_tarifa);
      return { ...p_tarifa, id: "t1" };
    }
    if (path === "costeo_tarifas") return altas.map(t => ({
      ...t, id: "t1", estado: "vigente", estado_aprobacion: "borrador", moneda: "USD",
      costeo_rutas: { puerto_origen: { name: "Shanghai" }, puerto_destino: { name: "Manzanillo" } },
      navieras: { name: "Naviera" }, tipos_contenedor: { name: "20GP" },
    }));
  });
  await page.getByLabel("Flete").fill("820");
  await page.getByRole("button", { name: "Importar 1 de 2" }).click();
  await expect(page.getByText(/USD 820/)).toBeVisible();
  await expect(page.getByText(/borrador/i)).toBeVisible();
  expect(altas).toEqual([expect.objectContaining({ ruta_id: "r", flete_base: 820, agente_id: "ag" })]);
});

test("CRM → cotización mixta → embarque → demora → almacenaje → proforma", async ({ page }) => {
  const submitted: unknown[] = [];
  await open(page, "/crm", (path, route, params) => {
    if (path === "cotizaciones") {
      if (params.has("id")) return [{ tipo_documento: "formal" }];
      return [{ id: "cot-a", folio: "COT-1", estado: "Aceptada", modo: "Marítimo", embarque_id: "emb-a" }];
    }
    if (path === "embarques") return [{ id: "emb-a", expediente: null, estado: "Borrador", modo: "Marítimo" }];
    const body = route.request().postDataJSON();
    submitted.push([path, body]);
    if (path === "rpc/cotizacion_tc_embarque") return false;
    if (path === "rpc/revalidar_tarifa_cotizacion") return { severidad: "sin_cambios", cambios: [] };
    if (path === "rpc/crear_embarque_borrador_desde_cotizacion") return "emb-a";
    if (path === "rpc/avanzar_estado_embarque") return { replay: false };
    if (path === "rpc/autorizar_demora") return true;
    if (path === "rpc/crear_proforma_atomica") return { id: "pf", numero: "PF-1", total_mxn: body.p_total_mxn };
  });
  await expect(page.getByRole("link", { name: "Ver embarque Borrador emb-a" })).toBeVisible();
  await page.getByRole("link", { name: "Ver cotización COT-1" }).click();
  const crear = page.getByRole("button", { name: "Crear embarque" });
  await page.getByLabel(/Tipo de cambio USD/).fill("-18");
  await expect(crear).toBeDisabled();
  await page.getByRole("button", { name: /Traer TC DOF/ }).click();
  await crear.click();
  const proforma = page.getByRole("button", { name: "Generar proforma" });
  await expect(proforma).toBeDisabled();
  await page.getByRole("button", { name: "Confirmar embarque" }).click();
  await page.getByRole("button", { name: /Ejemplo/ }).click();
  await expect(page.getByText("Confirmado", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Autorizar demora" }).click();
  await expect(page.getByText("7 días · 1 periodos")).toBeVisible();
  await page.getByLabel("Salida").fill("2026-10-08");
  await expect(page.getByText("8 días · 2 periodos")).toBeVisible();
  await expect(page.getByText(/464\.00/)).toBeVisible();
  await proforma.click();
  await expect(page.getByText("PF-1")).toBeVisible();
  expect(submitted).toEqual([
    ["rpc/cotizacion_tc_embarque", { p_id: "cot-a", p_tc: 18.5 }],
    ["rpc/revalidar_tarifa_cotizacion", { p_cotizacion_id: "cot-a" }],
    ["rpc/crear_embarque_borrador_desde_cotizacion", { p_cotizacion_id: "cot-a" }],
    ["rpc/avanzar_estado_embarque", expect.objectContaining({ p_embarque_id: "emb-a", p_nuevo_estado: "Confirmado" })],
    ["rpc/autorizar_demora", expect.objectContaining({ p_decision: "autorizar", p_monto_revisado: 500 })],
    ["rpc/crear_proforma_atomica", expect.objectContaining({ p_total_usd: 500, p_total_mxn: 464, p_embarque_id: "emb-a" })],
  ]);
});

test("vista previa de desarrollo: el visor recibe el PDF generado en Chromium", async ({ page }) => {
  await open(page, "/cotizaciones/cot-a");
  await page.getByRole("link", { name: "Previsualizar PDF" }).click();
  const frame = page.locator("iframe");
  await expect(frame).toHaveAttribute("src", /^blob:/, { timeout: 15_000 });
  const header = await frame.evaluate(async element => {
    if (!(element instanceof HTMLIFrameElement)) throw Error("Se esperaba el visor de PDF");
    const pdf = await fetch(element.src).then(r => r.blob());
    return pdf.slice(0, 5).text();
  });
  expect(header).toBe("%PDF-");
});

test("portal cliente: navegación por teclado al embarque, sin importes", async ({ page }) => {
  await open(page, "/portal", path => path === "client_users"
    ? [{ cliente_id: "cli-a", clientes: { nombre: "Cliente Norte" } }] : undefined);
  await page.getByRole("button", { name: "Mis embarques" }).click();
  const area = page.getByRole("region", { name: "Cliente Norte" });
  await expect(area).not.toContainText(/USD|MXN|\$/);
  await area.getByRole("link", { name: "Ver embarque EXP-1" }).press("Enter");
  await expect(page.getByText("Seguimiento del embarque")).toBeVisible();
});

test("búsqueda y avisos: marcar una organización no altera la otra", async ({ page }) => {
  const counts = new Map([["eq.org-a", 2], ["eq.org-b", 7]]);
  await open(page, "/avisos", async (path, route, params) => {
    if (path === "rpc/busqueda_global") return [{ label: "EXP-A" }];
    if (path === "rpc/busqueda_global_en_org" && route.request().postDataJSON().p_org === "org-b") return [{ label: "EXP-B" }];
    if (path !== "notificaciones_internas") throw Error("Recurso inesperado");
    const org = params.get("organization_id");
    if (!org || !counts.has(org) || params.get("leida") !== "eq.false") throw Error("Ámbito inválido");
    if (route.request().method() === "HEAD") {
      await route.fulfill({ headers: { "content-range": "*/" + counts.get(org) } });
      return;
    }
    if (route.request().method() === "PATCH" && route.request().postDataJSON().leida === true) {
      counts.set(org, 0);
      return [];
    }
  });
  const buscar = page.getByRole("button", { name: "Buscar expediente" });
  await buscar.click();
  await expect(page.getByText("EXP-A · 2")).toBeVisible();
  await page.getByText("Marcar avisos").click();
  await expect(page.getByText("EXP-A · 0")).toBeVisible();
  await page.getByText("Cambiar organización").click();
  await buscar.click();
  await expect(page.getByText("EXP-B · 7")).toBeVisible();
});
