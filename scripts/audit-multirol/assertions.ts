import type { Page } from "@playwright/test";
import { waitForPageReady, type RouteAuditResult } from "./session";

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
  await waitForPageReady(page);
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

function rutaValida(snap: { finalUrl: string; bodyText: string }) {
  return !snap.finalUrl.includes("/login") && !snap.finalUrl.includes("/sin-acceso") && snap.bodyText.trim().length > 20;
}

async function checkNegativo(
  page: Page,
  cfg: { url: string; name: string; patron: RegExp; okDetail: string; failLabel: (match: string) => string },
): Promise<AssertionResult> {
  const snap = await gotoAndRead(page, cfg.url);
  const valida = rutaValida(snap);
  const match = snap.bodyText.match(cfg.patron);
  return {
    name: cfg.name,
    pass: valida && match === null,
    detail: !valida ? `Ruta inválida o vacía (${snap.finalUrl})` : match ? cfg.failLabel(match[0]) : cfg.okDetail,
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
    results.push(await checkNegativo(page, {
      url: `${baseUrl}/reportes/cierre-mensual`, name: "cierre-mensual-sin-prefijo-duplicado",
      patron: /\b(USDUSD|MXNMXN|EUREUR)\b/, okDetail: "Sin prefijos duplicados", failLabel: (m) => `Prefijo duplicado: ${m}`,
    }));
    results.push(await checkNegativo(page, {
      url: `${baseUrl}/tesoreria/flujo`, name: "flujo-proyectado-sin-nan",
      patron: /\b(NaN|undefined)\b/, okDetail: "Sin NaN/undefined", failLabel: (m) => `Texto inválido: ${m}`,
    }));
  } else if (role === "coordinador") {
    const prov = await gotoAndRead(page, `${baseUrl}/proveedores`);
    const denied = prov.finalUrl.includes("/sin-acceso") || /sin acceso|no tienes acceso/i.test(prov.bodyText);
    const contentLen = prov.mainText.trim().length;
    const hasHeading = /sin acceso/i.test(prov.bodyText);
    results.push({
      name: "sin-acceso-estado-vacio",
      pass: denied && hasHeading && contentLen > 20,
      detail: `url=${prov.finalUrl}, mainLen=${contentLen}, hasHeading=${hasHeading}`,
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
    results.push(await checkNegativo(page, {
      url: `${baseUrl}/operaciones`, name: "operaciones-sin-plural-roto",
      patron: /\b1 embarques activos\b/i, okDetail: "Pluralización correcta", failLabel: () => "Apareció '1 embarques activos'",
    }));
  } else if (role === "admin") {
    results.push(await checkNegativo(page, {
      url: `${baseUrl}/compras/facturas`, name: "facturas-cxp-sin-nan",
      patron: /\b(NaN|undefined)\b/, okDetail: "Sin NaN/undefined", failLabel: (m) => `Texto inválido: ${m}`,
    }));
    results.push(await checkNegativo(page, {
      url: `${baseUrl}/embarques/demoras`, name: "embarques-demoras-sin-nan",
      patron: /\b(NaN|undefined)\b/, okDetail: "Demoras sin NaN/undefined", failLabel: (m) => `Texto inválido: ${m}`,
    }));
  } else if (role === "broker") {
    results.push(await checkNegativo(page, {
      url: `${baseUrl}/broker`, name: "broker-inicio-sin-nan",
      patron: /\b(NaN|undefined)\b/, okDetail: "Portal broker sin NaN/undefined", failLabel: (m) => `Texto inválido: ${m}`,
    }));
    const crm = await gotoAndRead(page, `${baseUrl}/crm`);
    const confined = crm.finalUrl.includes("/broker") || crm.finalUrl.includes("/sin-acceso");
    results.push({
      name: "broker-confinado-a-portal",
      pass: confined,
      detail: `url=${crm.finalUrl}`,
    });
  }

  return results;
}
