import fs from "node:fs";
import path from "node:path";

export type BrowserChannel = "chrome" | "msedge" | "chromium";
export type AuditMode = "audit" | "live";

export interface RoleUserConfig {
  role: string;
  label: string;
  email: string;
  password: string;
  routes: string[];
}

export interface MultiRolConfigFile {
  baseUrl: string;
  orgName: string;
  users: RoleUserConfig[];
}

export interface CliOptions {
  mode: AuditMode;
  headed: boolean;
  channel: BrowserChannel;
  rolesFilter: Set<string> | null;
  baseUrlOverride: string | null;
  usersPath: string;
}

function readFlag(args: string[], prefix: string): string | null {
  const hit = args.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : null;
}

export function parseCliOptions(argv: string[]): CliOptions {
  const modeRaw = readFlag(argv, "--mode=");
  const mode: AuditMode = modeRaw === "live" ? "live" : "audit";
  const headed = argv.includes("--headed") || mode === "live";
  const channelRaw = readFlag(argv, "--channel=");
  const channel: BrowserChannel =
    channelRaw === "msedge" || channelRaw === "chromium" ? channelRaw : "chrome";
  const rolesRaw = readFlag(argv, "--roles=");
  const rolesFilter = rolesRaw
    ? new Set(rolesRaw.split(",").map((r) => r.trim()).filter(Boolean))
    : null;
  const baseUrlOverride = readFlag(argv, "--base-url=");
  const usersFlag = readFlag(argv, "--users=");
  const usersPath = path.resolve(process.cwd(), usersFlag || ".audit-users.local.json");
  return { mode, headed, channel, rolesFilter, baseUrlOverride, usersPath };
}

export function loadUsersConfig(opts: CliOptions): {
  baseUrl: string;
  orgName: string;
  users: RoleUserConfig[];
} {
  if (!fs.existsSync(opts.usersPath)) {
    throw new Error(
      `No existe ${opts.usersPath}. Copia scripts/audit-multirol/users.example.json a .audit-users.local.json.`,
    );
  }
  const parsed = JSON.parse(fs.readFileSync(opts.usersPath, "utf8")) as MultiRolConfigFile;
  const baseUrl = (opts.baseUrlOverride || parsed.baseUrl || "https://librecarga.com").replace(/\/+$/, "");
  const users = opts.rolesFilter
    ? parsed.users.filter((u) => opts.rolesFilter!.has(u.role))
    : parsed.users;
  if (users.length === 0) {
    throw new Error("No hay usuarios seleccionados para ejecutar.");
  }
  for (const u of users) {
    if (!u.email || !u.password || u.password === "CHANGE_ME") {
      throw new Error(`Credencial incompleta o de ejemplo para el rol "${u.role}" en ${opts.usersPath}.`);
    }
  }
  return { baseUrl, orgName: parsed.orgName || "", users };
}
