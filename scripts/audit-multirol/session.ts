import fs from "node:fs";
import path from "node:path";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { runRoleAssertions, type AssertionResult } from "./assertions";
import type { RoleUserConfig } from "./config";

export interface RouteAuditResult {
  route: string;
  finalUrl: string;
  title: string;
  overflowX: boolean;
  httpErrors: Array<{ status: number; url: string }>;
  consoleErrors: string[];
  pageErrors: string[];
  screenshotPath: string;
}

export interface RoleSessionResult {
  role: string;
  label: string;
  email: string;
  loginOk: boolean;
  orgVerified: boolean;
  loginError?: string;
  routes: RouteAuditResult[];
  assertions: AssertionResult[];
}

function slugifyRoute(route: string): string {
  return route.replace(/^\//, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "") || "root";
}

export async function waitForPageReady(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle", { timeout: 12_000 }).catch(() => {});
  await page
    .waitForFunction(
      () => {
        if (document.readyState !== "complete") return false;
        const mainText = document.querySelector("main")?.textContent?.trim() ?? "";
        const bodyText = document.body?.innerText?.trim() ?? "";
        return mainText.length > 0 || bodyText.length > 20;
      },
      { timeout: 8_000 },
    )
    .catch(() => {});
  await page
    .evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    )
    .catch(() => {});
}

async function loginRole(
  page: Page,
  baseUrl: string,
  user: RoleUserConfig,
  orgName: string,
): Promise<{ ok: boolean; orgVerified: boolean; error?: string }> {
  await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded", timeout: 30_000 });
  const emailInput = page.locator('input[type="email"], input[name="email"]').first();
  const passInput = page.locator('input[type="password"], input[name="password"]').first();
  await emailInput.waitFor({ state: "visible", timeout: 15_000 });
  await emailInput.fill(user.email);
  await passInput.fill(user.password);
  await page.locator('button[type="submit"]').first().click();

  await page.waitForURL((url) => !url.pathname.endsWith("/login"), { timeout: 25_000 });
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});

  if (!orgName) return { ok: true, orgVerified: true };
  const bodyText = await page.locator("body").innerText().catch(() => "");
  return { ok: true, orgVerified: bodyText.includes(orgName) };
}

async function auditRoute(
  page: Page,
  baseUrl: string,
  role: string,
  route: string,
  outDir: string,
): Promise<RouteAuditResult> {
  const httpErrors: Array<{ status: number; url: string }> = [];
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  const onResp = (res: { status: () => number; url: () => string }) => {
    if (res.status() >= 400) httpErrors.push({ status: res.status(), url: res.url() });
  };
  const onConsole = (msg: { type: () => string; text: () => string }) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  };
  const onPageErr = (err: Error) => {
    pageErrors.push(err.message);
  };

  page.on("response", onResp);
  page.on("console", onConsole);
  page.on("pageerror", onPageErr);

  try {
    await page.goto(`${baseUrl}${route}`, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await waitForPageReady(page);
    const title = await page.title();
    const overflowX = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    const screenshotPath = path.join(outDir, `${role}-${slugifyRoute(route)}.png`);
    await page.screenshot({ path: screenshotPath, fullPage: false });
    return {
      route,
      finalUrl: page.url(),
      title,
      overflowX,
      httpErrors,
      consoleErrors,
      pageErrors,
      screenshotPath,
    };
  } finally {
    page.off("response", onResp);
    page.off("console", onConsole);
    page.off("pageerror", onPageErr);
  }
}

export async function runRoleSession(params: {
  browser: Browser;
  baseUrl: string;
  orgName: string;
  user: RoleUserConfig;
  outDir: string;
  keepOpen: boolean;
}): Promise<{ result: RoleSessionResult; context: BrowserContext }> {
  const { browser, baseUrl, orgName, user, outDir, keepOpen } = params;
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  fs.mkdirSync(outDir, { recursive: true });

  let login: { ok: boolean; orgVerified: boolean; error?: string };
  try {
    login = await loginRole(page, baseUrl, user, orgName);
  } catch (err) {
    return {
      result: {
        role: user.role,
        label: user.label,
        email: user.email,
        loginOk: false,
        orgVerified: false,
        loginError: err instanceof Error ? err.message : String(err),
        routes: [],
        assertions: [],
      },
      context,
    };
  }

  const routes: RouteAuditResult[] = [];
  let assertions: AssertionResult[] = [];
  if (!keepOpen) {
    for (const route of user.routes) {
      routes.push(await auditRoute(page, baseUrl, user.role, route, outDir));
    }
    if (login.ok) {
      try {
        assertions = await runRoleAssertions(page, baseUrl, user.role, routes);
      } catch (err) {
        assertions = [{
          name: "assertions-runner",
          pass: false,
          detail: err instanceof Error ? err.message : String(err),
        }];
      }
    }
  }
  return {
    result: {
      role: user.role,
      label: user.label,
      email: user.email,
      loginOk: login.ok,
      orgVerified: login.orgVerified,
      loginError: login.error,
      routes,
      assertions,
    },
    context,
  };
}
