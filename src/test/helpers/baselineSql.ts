import { readFileSync } from "node:fs";
import { resolve } from "node:path";

let cachedBaseline: string | null = null;

export function readBaselineSql(): string {
  if (cachedBaseline === null) {
    cachedBaseline = readFileSync(
      resolve(process.cwd(), "supabase/schema/baseline.sql"),
      "utf8",
    );
  }
  return cachedBaseline;
}

function qualify(name: string): string {
  return name.includes(".") ? name : `public.${name}`;
}

export function extractBaselineFunction(name: string): {
  header: string;
  body: string;
  full: string;
} {
  const qualified = qualify(name);
  const sql = readBaselineSql();
  const declarations = [
    ...sql.matchAll(/^[ \t]*CREATE(?:[ \t]+OR[ \t]+REPLACE)?[ \t]+FUNCTION[ \t]+([^\r\n(]+)\(/gmi),
  ];
  const matching = declarations.filter((d) => d[1].trim() === qualified);
  if (matching.length !== 1) {
    throw new Error(`Expected exactly one function ${qualified}; found ${matching.length}`);
  }
  const declaration = matching[0];
  const next = declarations[declarations.indexOf(declaration) + 1];
  const statement = sql.slice(declaration.index, next?.index ?? sql.length);
  const headerMatch = statement.match(
    /^([ \t]*CREATE(?: OR REPLACE)? FUNCTION [a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*\([^$;]*?^[ \t]*AS[ \t]+)(\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$)\r?\n/m,
  );
  if (!headerMatch) {
    throw new Error(`Missing dollar-quoted header for ${qualified}`);
  }
  const tag = headerMatch[2];
  const bodyStart = headerMatch[0].length;
  const escapedTag = tag.replace(/\$/g, "\\$");
  const closeRegex = new RegExp(`${escapedTag};[ \\t]*(?:\\r?\\n|$)`);
  const closeMatch = closeRegex.exec(statement.slice(bodyStart));
  if (!closeMatch) {
    throw new Error(`Missing closing dollar-quote ${tag}; for ${qualified}`);
  }
  const header = headerMatch[1];
  const body = statement.slice(bodyStart, bodyStart + closeMatch.index);
  return { header, body, full: `${header}\n${body}` };
}

export function extractBaselineView(name: string): string {
  const qualified = qualify(name);
  const sql = readBaselineSql();
  const escaped = qualified.replace(/\./g, "\\.");
  const match = sql.match(
    new RegExp(`^CREATE VIEW ${escaped} AS\\r?\\n[\\s\\S]*?;\\r?$`, "m"),
  );
  if (!match) {
    throw new Error(`View ${qualified} not found in supabase/schema/baseline.sql`);
  }
  return match[0];
}

export function extractBaselineTable(name: string): string {
  const qualified = qualify(name);
  const sql = readBaselineSql();
  const escaped = qualified.replace(/\./g, "\\.");
  const match = sql.match(
    new RegExp(`^CREATE TABLE ${escaped} \\([\\s\\S]*?^\\);\\r?$`, "m"),
  );
  if (!match) {
    throw new Error(`Table ${qualified} not found in supabase/schema/baseline.sql`);
  }
  return match[0];
}

export function extractBaselineTrigger(triggerName: string): string {
  const sql = readBaselineSql();
  const escaped = triggerName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = sql.match(
    new RegExp(`^CREATE(?: CONSTRAINT)? TRIGGER ${escaped}\\b[^;]*;`, "m"),
  );
  if (!match) {
    throw new Error(`Trigger ${triggerName} not found in supabase/schema/baseline.sql`);
  }
  return match[0];
}

export function extractBaselinePolicies(tableName: string): string[] {
  const qualified = qualify(tableName);
  const sql = readBaselineSql();
  const escaped = qualified.replace(/\./g, "\\.");
  const matches = [
    ...sql.matchAll(
      new RegExp(`^CREATE POLICY (?:"[^"]+"|[a-z_][a-z0-9_]*) ON ${escaped}[\\s\\S]*?;\\r?$`, "gm"),
    ),
  ];
  return matches.map((m) => m[0]);
}

export function extractBaselineAclLines(targetName: string): string[] {
  const qualified = qualify(targetName);
  const sql = readBaselineSql();
  return sql
    .split(/\r?\n/)
    .filter(
      (line) =>
        (line.startsWith("REVOKE ") || line.startsWith("GRANT ")) &&
        (line.includes(` ${qualified}(`) || line.includes(` ${qualified} `)),
    );
}
