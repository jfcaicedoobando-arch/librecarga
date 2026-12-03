import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser } from "@playwright/test";
import { loadUsersConfig, parseCliOptions, type BrowserChannel } from "./config";
import { runRoleSession, type RoleSessionResult } from "./session";

async function launchBrowser(channel: BrowserChannel, headless: boolean): Promise<Browser> {
  if (channel === "chromium") return chromium.launch({ headless });
  try {
    return await chromium.launch({ channel, headless });
  } catch {
    console.warn(`⚠️  No se pudo abrir channel="${channel}", usando Chromium incluido.`);
    return chromium.launch({ headless });
  }
}

function stripQuery(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    return `${u.origin}${u.pathname}`;
  } catch {
    return rawUrl.split("?")[0] ?? rawUrl;
  }
}

function appendRoleDetails(lines: string[], r: RoleSessionResult): void {
  for (const rt of r.routes) {
    for (const h of rt.httpErrors) {
      lines.push(`- HTTP ${h.status} en \`${rt.route}\`: \`${stripQuery(h.url)}\``);
    }
    for (const c of rt.consoleErrors) {
      lines.push(`- Console error en \`${rt.route}\`: ${c.slice(0, 180)}`);
    }
    for (const p of rt.pageErrors) {
      lines.push(`- Page error en \`${rt.route}\`: ${p.slice(0, 180)}`);
    }
  }
}

function buildMarkdownReport(
  baseUrl: string,
  orgName: string,
  results: RoleSessionResult[],
): string {
  const lines: string[] = [
    `# Auditoría Multi-Rol en Paralelo (${orgName || "Org"})`,
    `- **Entorno:** ${baseUrl}`,
    `- **Fecha:** ${new Date().toISOString()}`,
    `- **Roles ejecutados en paralelo:** ${results.length}`,
    "",
  ];
  for (const r of results) {
    lines.push(`## ${r.label} (\`${r.role}\` · \`${r.email}\`)`);
    lines.push(`- **Login:** ${r.loginOk ? "OK" : `FAIL (${r.loginError ?? "error"})`} · **Org visible:** ${r.orgVerified ? "Sí" : "No verificada"}`);
    if (r.routes.length > 0) {
      lines.push("", "| Ruta | Title | Overflow X | HTTP >=400 | Console/Page Errors |", "| :--- | :--- | :---: | :---: | :---: |");
      for (const rt of r.routes) {
        const errs = rt.consoleErrors.length + rt.pageErrors.length;
        lines.push(`| \`${rt.route}\` | ${rt.title || "—"} | ${rt.overflowX ? "Sí" : "No"} | ${rt.httpErrors.length} | ${errs} |`);
      }
      appendRoleDetails(lines, r);
    }
    if (r.assertions.length > 0) {
      lines.push("", "| Check | Estado | Detalle |", "| :--- | :---: | :--- |");
      for (const a of r.assertions) {
        lines.push(`| \`${a.name}\` | ${a.pass ? "PASS" : "FAIL"} | ${a.detail} |`);
      }
    }
    lines.push("");
  }
  return lines.join("\n");
}

async function main() {
  const opts = parseCliOptions(process.argv.slice(2));
  const { baseUrl, orgName, users } = loadUsersConfig(opts);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const outDir = path.resolve(process.cwd(), "test-results", "audit-multirol", stamp);

  console.log(`🚀 Iniciando ${users.length} contextos aislados en paralelo (${opts.channel}, ${opts.headed ? "headed" : "headless"})...`);
  const browser = await launchBrowser(opts.channel, !opts.headed);

  try {
    const settled = await Promise.all(
      users.map((user) =>
        runRoleSession({
          browser,
          baseUrl,
          orgName,
          user,
          outDir,
          keepOpen: opts.mode === "live",
        }),
      ),
    );

    const results = settled.map((s) => s.result);
    let hasFailures = false;
    for (const r of results) {
      const httpErrors = r.routes.flatMap((x) => x.httpErrors.filter((e) => !(e.status === 429 && e.url.includes("sentry-tunnel"))));
      const pageErrCount = r.routes.reduce((acc, x) => acc + x.pageErrors.length, 0);
      const failedAssertions = r.assertions.filter((a) => !a.pass);
      if (!r.loginOk || httpErrors.length > 0 || pageErrCount > 0 || failedAssertions.length > 0) {
        hasFailures = true;
      }
      const passed = r.assertions.length - failedAssertions.length;
      console.log(
        `  • [${r.role}] login=${r.loginOk ? "OK" : "FAIL"} org=${r.orgVerified ? "OK" : "?"} rutas=${r.routes.length} http>=400=${httpErrors.length} pageErr=${pageErrCount} checks=${passed}/${r.assertions.length}`,
      );
    }

    if (opts.mode === "live") {
      console.log("\n🟢 Ventanas abiertas en paralelo. Presiona Ctrl+C para cerrar todas las sesiones.");
      await new Promise<void>((resolve) => {
        process.once("SIGINT", () => resolve());
        process.once("SIGTERM", () => resolve());
      });
    } else {
      fs.mkdirSync(outDir, { recursive: true });
      const reportPath = path.join(outDir, "REPORT.md");
      fs.writeFileSync(reportPath, buildMarkdownReport(baseUrl, orgName, results), "utf8");
      console.log(`\n📄 Reporte guardado en: ${reportPath}`);
      if (hasFailures) process.exitCode = 1;
    }
  } finally {
    await browser.close();
  }
}

void main();
