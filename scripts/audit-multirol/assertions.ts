import type { Page } from "@playwright/test";
import type { RouteAuditResult } from "./session";

export interface AssertionResult {
  name: string;
  pass: boolean;
  detail: string;
}

interface PageSnapshot {
  finalUrl: string;
  title: string;
  bodyText: string;
  mainText: string;
}

async function gotoAndRead(page: Page, url: string): Promise<PageSnapshot> {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 12_000 }).catch(() => {});
  await page.waitForTimeout(800);
  const title = await page.title();
  const bodyText = await page.locator("body").innerText().catch(() => "");
  const mainText = await page.locator("main").innerText().catch(() => "");
  return { finalUrl: page.url(), title, bodyText, mainText };
}

function checkDynamicTitles(routes: RouteAuditResult[]): AssertionResult {
  const stale = routes.filter((r) => {
    const t = r.title.trim();
    return (
      !t ||
      t === "Iniciar sesión · Libre Carga" ||
      t === "Software para agencias de carga en México | Libre Carga"
    );
  });
  return {
    name: "titulos-dinamicos",
    pass: stale.length === 0,
    detail:
      stale.length === 0
        ? `${routes.length} rutas con título dinámico`
        : `Título estático/vacío en: ${stale.map((s) => s.route).join(", ")}`,
  };
}

export async function runRoleAssertions(
  page: Page,
  baseUrl: string,
  role: string,
  routes: RouteAuditResult[],
): Promise<AssertionResult[]> {
  const results: AssertionResult[] = [checkDynamicTitles(routes)];

  if (role === "contador") {
    const cierre = await gotoAndRead(page, `${baseUrl}/reportes/cierre-mensual`);
    const dupMatch = cierre.bodyText.match(/\b(USDUSD|MXNMXN|EUREUR)\b/);
    results.push({
      name: "cierre-mensual-sin-prefijo-duplicado",
      pass: dupMatch === null,
      detail: dupMatch ? `Prefijo duplicado: ${dupMatch[0]}` : "Sin prefijos duplicados",
    });

    const flujo = await gotoAndRead(page, `${baseUrl}/tesoreria/flujo`);
    const nanMatch = flujo.bodyText.match(/\b(NaN|undefined)\b/);
    results.push({
      name: "flujo-proyectado-sin-nan",
      pass: nanMatch === null,
      detail: nanMatch ? `Texto inválido: ${nanMatch[0]}` : "Sin NaN/undefined",
    });
  } else if (role === "coordinador") {
    const prov = await gotoAndRead(page, `${baseUrl}/proveedores`);
    const denied = prov.finalUrl.includes("/sin-acceso") || /sin acceso|no tienes acceso/i.test(prov.bodyText);
    const contentLen = Math.max(prov.mainText.trim().length, prov.bodyText.trim().length);
    const hasHeading = /sin acceso/i.test(prov.bodyText);
    results.push({
      name: "sin-acceso-estado-vacio",
      pass: denied && hasHeading && contentLen > 20,
      detail: `url=${prov.finalUrl}, textLen=${contentLen}, hasHeading=${hasHeading}`,
    });
  } else if (role === "kam") {
    const pricing = await gotoAndRead(page, `${baseUrl}/costeo/tarifas?tab=bandeja`);
    const hasBandeja = /bandeja de pricing/i.test(pricing.bodyText);
    const hasErr = pricing.bodyText.includes("CREATE_COTIZACION_FROM_OP");
    results.push({
      name: "pricing-bandeja-visible",
      pass: hasBandeja && !hasErr,
      detail: `bandeja=${hasBandeja}, errorOp=${hasErr}`,
    });
  } else if (role === "agente") {
    const tarifas = await gotoAndRead(page, `${baseUrl}/agente/tarifas`);
    results.push({
      name: "tarifas-titulo-dinamico",
      pass: tarifas.title === "Mis Tarifas · Libre Carga",
      detail: `title="${tarifas.title}"`,
    });
  } else if (role === "gerente_ops") {
    const ops = await gotoAndRead(page, `${baseUrl}/operaciones`);
    const brokenPlural = /\b1 embarques activos\b/i.test(ops.bodyText);
    results.push({
      name: "operaciones-sin-plural-roto",
      pass: !brokenPlural,
      detail: brokenPlural ? "Apareció '1 embarques activos'" : "Pluralización correcta",
    });
  } else if (role === "admin") {
    const cxp = await gotoAndRead(page, `${baseUrl}/compras/facturas`);
    const nanMatch = cxp.bodyText.match(/\b(NaN|undefined)\b/);
    results.push({
      name: "facturas-cxp-sin-nan",
      pass: nanMatch === null,
      detail: nanMatch ? `Texto inválido: ${nanMatch[0]}` : "Sin NaN/undefined",
    });
  }

  return results;
}
