/**
 * Orchestrator de rutas. Compone los grupos por guarda + layout.
 * Carga de forma diferida los grupos autenticados para evitar incluir
 * `ROLE_ROUTE_MATRIX` y el catálogo completo de rutas en la carga pública.
 */
import { Routes, useLocation } from "react-router";
import { lazy, Suspense, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { getSentryReady, subscribeSentryReady } from "@/lib/observability/sentry/runtimeState";
import { useAuth } from "@/lib/contexts/AuthContext";
import type { AppRole } from "@/types/appRole";
import RouteLoadingFallback from "./components/layout/RouteLoadingFallback";
import { publicRoutes } from "./routes/publicRoutes";

type RouteGroupKey = "portal" | "agente" | "broker" | "admin" | "app";
type RouteGroupMap = Partial<Record<RouteGroupKey, ReactNode>>;

const SentryRouteReporter = lazy(() => import("@/lib/observability/sentry/RouteReporter"));

const PUBLIC_EXACT_PATHS = new Set([
  "/",
  "/login",
  "/reset-password",
  "/portal/login",
  "/ayuda",
  "/legal/privacidad",
  "/legal/terminos",
  "/legal/seguridad",
  "/recursos/guia-carta-porte-3",
  "/recursos/guia-incoterms-2020",
  "/recursos/guia-puertos-mexico",
  "/onboarding",
  "/sin-acceso",
  ...(import.meta.env.DEV ? ["/logo-preview"] : []),
]);

const ROUTE_GROUP_LOADERS: Record<RouteGroupKey, () => Promise<ReactNode>> = {
  portal: () => import("./routes/portalRoutes").then((m) => m.portalRoutes),
  agente: () => import("./routes/agenteRoutes").then((m) => m.agenteRoutes),
  broker: () => import("./routes/brokerRoutes").then((m) => m.brokerRoutes),
  admin: () => import("./routes/adminRoutes").then((m) => m.adminRoutes),
  app: () => import("./routes/appRoutes").then((m) => m.appRoutes),
};

const loadedRouteGroups: RouteGroupMap = {};
const pendingRouteGroups: Partial<Record<RouteGroupKey, Promise<void>>> = {};

function loadRouteGroup(key: RouteGroupKey): Promise<void> {
  if (key in loadedRouteGroups) return Promise.resolve();
  pendingRouteGroups[key] ??= ROUTE_GROUP_LOADERS[key]()
    .then((routes) => {
      loadedRouteGroups[key] = routes;
    })
    .finally(() => {
      delete pendingRouteGroups[key];
    });
  return pendingRouteGroups[key];
}

function normalizePath(pathname: string): string {
  return pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
}

function isPublicPath(path: string): boolean {
  return (
    PUBLIC_EXACT_PATHS.has(path) ||
    path.startsWith("/tracking/") ||
    path.startsWith("/portal/proformas/")
  );
}

const PREFIX_GROUPS: ReadonlyArray<[string, RouteGroupKey]> = [
  ["/portal", "portal"],
  ["/agente", "agente"],
  ["/broker", "broker"],
  ["/admin", "admin"],
];

function resolveUrlGroup(pathname: string): RouteGroupKey | null {
  const path = normalizePath(pathname);
  if (isPublicPath(path)) return null;
  const matched = PREFIX_GROUPS.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`));
  return matched ? matched[1] : "app";
}

function resolveRoleGroups(hasUser: boolean, role: AppRole | null): RouteGroupKey[] {
  if (!hasUser || !role) return [];
  if (role === "cliente") return ["portal"];
  if (role === "agente_carga") return ["agente"];
  if (role === "broker") return ["broker"];
  if (role === "super_admin") return ["admin", "app"];
  return ["app"];
}

function resolveNeededGroups(pathname: string, hasUser: boolean, role: AppRole | null): RouteGroupKey[] {
  const groups = new Set<RouteGroupKey>(resolveRoleGroups(hasUser, role));
  const urlGroup = resolveUrlGroup(pathname);
  if (urlGroup) groups.add(urlGroup);
  return [...groups];
}

function RouteTelemetry({ routeElements }: { routeElements: ReactNode }) {
  const ready = useSyncExternalStore(subscribeSentryReady, getSentryReady, () => false);
  return ready ? <SentryRouteReporter>{routeElements}</SentryRouteReporter> : null;
}

export const AppRoutes = () => {
  const { pathname } = useLocation();
  const { user, role } = useAuth();
  const [groups, setGroups] = useState<RouteGroupMap>(() => ({ ...loadedRouteGroups }));

  const urlGroup = resolveUrlGroup(pathname);
  const hasUser = Boolean(user);
  const needed = useMemo(
    () => resolveNeededGroups(pathname, hasUser, role),
    [pathname, hasUser, role],
  );

  useEffect(() => {
    const missing = needed.filter((key) => !(key in loadedRouteGroups));
    if (missing.length === 0) return;
    let active = true;
    for (const key of missing) {
      void loadRouteGroup(key).then(() => {
        if (active) setGroups({ ...loadedRouteGroups });
      });
    }
    return () => {
      active = false;
    };
  }, [needed]);

  if (urlGroup !== null && !(urlGroup in groups)) {
    return <RouteLoadingFallback />;
  }

  const routeElements = (
    <>
      {groups.portal}
      {groups.agente}
      {groups.broker}
      {groups.admin}
      {groups.app}
      {publicRoutes}
    </>
  );

  return (
    <>
      <Routes>{routeElements}</Routes>
      <Suspense fallback={null}>
        <RouteTelemetry routeElements={routeElements} />
      </Suspense>
    </>
  );
};
