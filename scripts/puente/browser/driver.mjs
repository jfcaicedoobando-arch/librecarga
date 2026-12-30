import { chromium } from "playwright";
import { login } from "../local-fixtures.mjs";
import { checkNetwork, serve, startRoles, url } from "./apps.mjs";

export async function runLocal(test, observer = null) {
  checkNetwork();
  const stops = [];
  let browser;
  try {
    const roles = await startRoles();
    stops.push(roles.stop);
    for (const key of ["lc", "lp"]) stops.push(await serve(key, roles.port));
    browser = await chromium.launch({
      headless: true,
      args: [
        "--disable-background-networking",
        "--disable-component-update",
        "--host-resolver-rules=MAP lc.localhost 127.0.0.1, MAP lp.localhost 127.0.0.1, MAP * ~NOTFOUND",
      ],
    });
    async function open(key, role, route, width = 1440) {
      const origin = url(key);
      const session = await login(key, role);
      const ctx = await browser.newContext({
        serviceWorkers: "block",
        viewport: { width, height: 960 },
        timezoneId: "America/Mexico_City",
        storageState: {
          cookies: [],
          origins: [{
            origin,
            localStorage: [{ name: "sb-" + key + "-auth-token", value: JSON.stringify(session) }],
          }],
        },
      });
      await ctx.route("**/*", (r) => {
        const target = new URL(r.request().url());
        if (target.origin === origin) return r.continue();
        observer?.blocked(target.origin);
        return r.abort();
      });
      await ctx.routeWebSocket("**/*", (socket) => {
        const target = new URL(socket.url());
        if (target.host !== new URL(origin).host) observer?.blocked(target.origin);
        return socket.close();
      });
      const page = await ctx.newPage();
      if (observer) page.on("download", () => observer.download());
      const errors = [], api = [], issues = [];
      page.setDefaultTimeout(18000);
      if (key === "lp") {
        // El aviso optativo puede aparecer tras vincular. Omitirlo como usuario
        // sin consentir comunicaciones ni cerrar otros diálogos de autorización.
        const notice = page.locator('dialog[open][aria-labelledby^="wa-onboarding-title-"]');
        await page.addLocatorHandler(notice, async () => {
          await notice.getByRole("button", { name: "Omitir por ahora", exact: true }).click();
        });
      }
      page.on("pageerror", (e) => errors.push(e.message.slice(0, 120)));
      page.on("response", (r) => {
        const path = new URL(r.url()).pathname;
        if (/^\/(rest|auth|functions|storage)\//.test(path)) {
          api.push([r.request().method(), path, r.status()]);
        }
        if (r.status() >= 400) issues.push([path, r.status()]);
      });
      const go = (path) => page.goto(origin + path, { waitUntil: "domcontentloaded", timeout: 30000 });
      await go(route);
      return { page, api, issues, errors, go, close: () => ctx.close() };
    }
    await test(open);
  } finally {
    if (browser) await browser.close();
    for (const stop of stops) stop();
  }
}
