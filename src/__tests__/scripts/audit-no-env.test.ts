import { describe, it, expect } from "vitest";
import { readdirSync } from "node:fs";
import {
  analizarEnv,
  auditarRaiz,
  CLAVES_PUBLICAS_ENV,
  listarEnvRastreados,
  PERMITIDOS,
} from "../../../scripts/audit-no-env";

/** JWT falso con el rol indicado (payload base64url, firma irrelevante). */
function jwtConRol(role: string): string {
  const payload = Buffer.from(JSON.stringify({ iss: "supabase", role }), "utf8").toString("base64url");
  return `eyJhbGciOiJIUzI1NiJ9.${payload}.firmafalsa1234567890`;
}

describe("audit-no-env · analizarEnv", () => {
  it("acepta un .env sólo con valores publishable", () => {
    const contenido = [
      "VITE_SUPABASE_URL=https://abcdefghijklmnopqrst.supabase.co",
      `VITE_SUPABASE_PUBLISHABLE_KEY=${jwtConRol("anon")}`,
      "VITE_SUPABASE_PROJECT_ID=abcdefghijklmnopqrst",
      "export VITE_SENTRY_DSN=https://public@o1.ingest.us.sentry.io/1",
    ].join("\n");

    expect(analizarEnv(".env", contenido)).toEqual([]);
  });

  it("detecta un JWT con rol service_role (incluso sin padding base64url)", () => {
    // role "service_role" produce payload base64url cuya longitud no es múltiplo de 4.
    const v = analizarEnv(".env", `VITE_SUPABASE_PUBLISHABLE_KEY=${jwtConRol("service_role")}`);
    expect(v).toHaveLength(1);
    expect(v[0]).toContain('rol "service_role"');
  });

  it("detecta claves server-side prohibidas con valor o prefijo export", () => {
    expect(analizarEnv(".env", "SUPABASE_DB_PASSWORD=superSecreta123")).toEqual([
      ".env: contiene el secreto server-side SUPABASE_DB_PASSWORD",
    ]);
    expect(analizarEnv(".env", "export DATABASE_URL=postgres://user:pass@host/db")).toEqual([
      ".env: contiene el secreto server-side DATABASE_URL",
    ]);
  });

  it("rechaza variables desconocidas fuera de la allowlist pública", () => {
    const v = analizarEnv(".env", "export CUSTOM_TOKEN=abc123\nFOO=bar");
    expect(v).toEqual([
      ".env: clave no permitida CUSTOM_TOKEN",
      ".env: clave no permitida FOO",
    ]);
  });

  it("ignora comentarios y claves vacías", () => {
    const contenido = "# SENTRY_AUTH_TOKEN=sntrys_xxx\nSENTRY_AUTH_TOKEN=\n";
    expect(analizarEnv(".env", contenido)).toEqual([]);
  });

  it("declara los archivos .env permitidos y las 6 claves públicas", () => {
    expect([...PERMITIDOS].sort()).toEqual([".env", ".env.e2e.example", ".env.example"]);
    expect([...CLAVES_PUBLICAS_ENV].sort()).toEqual([
      "SUPABASE_PUBLISHABLE_KEY",
      "SUPABASE_URL",
      "VITE_SENTRY_DSN",
      "VITE_SUPABASE_PROJECT_ID",
      "VITE_SUPABASE_PUBLISHABLE_KEY",
      "VITE_SUPABASE_URL",
    ]);
  });

  it("rechaza archivos .env anidados y valida el repositorio real", () => {
    const nested = auditarRaiz(process.cwd(), ["e2e/.env", "supabase/.env.local"]);
    expect(nested).toHaveLength(2);
    expect(nested[0]).toContain("e2e/.env");
    expect(nested[1]).toContain("supabase/.env.local");

    const root = process.cwd();
    expect(auditarRaiz(root, [...readdirSync(root), ...listarEnvRastreados(root)])).toEqual([]);
  });
});
