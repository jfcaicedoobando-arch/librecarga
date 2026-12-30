/**
 * Regresión estructural de `appRoutes.tsx`.
 *
 * v13.175.0 — Rediseño Compras (Ola A): el módulo se unifica bajo `/compras/*`
 * y las rutas legacy (`/cxp`, `/cxp/por-*`, `/proveedores`) redirigen preservando
 * querystring vía `<RedirectPreserveSearch />`.
 */
import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import {
  Children,
  isValidElement,
  Suspense,
  type ReactElement,
  type ReactNode,
} from "react";
import { Navigate } from "react-router";
import { appRoutes } from "../appRoutes";
import { LeadDetalle } from "../appRoutes.lazy";
import { ProtectedRoute } from "@/features/auth/components/ProtectedRoute";
import { RedirectPreserveSearch } from "@/routes/RedirectPreserveSearch";
import type { AppRole } from "@/types/appRole";
import {
  COMPRAS_READ_ROLES,
  FINANCE_READ_ROLES,
  TESORERIA_READ_ROLES,
  PROFIT_READ_ROLES,
  PAPELERA_ROLES,
  IDEMPOTENCIA_ROLES,
  AUDITORIA_ROLES,
} from "@/lib/access/roleRouteMatrix";

vi.mock("@/components/layout/Layout", () => ({
  Layout: () => <main data-testid="operational-layout" />,
}));

interface RouteProps {
  path?: string;
  element?: ReactNode;
  children?: ReactNode;
}

interface RouteRecord {
  path: string;
  element: ReactElement | null;
}

function collectRoutes(node: ReactNode, acc: RouteRecord[] = []): RouteRecord[] {
  Children.forEach(node, (child) => {
    if (!isValidElement(child)) return;
    const props = (child as ReactElement).props as RouteProps;
    if (typeof props.path === "string") {
      acc.push({
        path: props.path,
        element: isValidElement(props.element) ? props.element : null,
      });
    }
    if (props.children) collectRoutes(props.children, acc);
  });
  return acc;
}

function getRolesFor(records: RouteRecord[], path: string): AppRole[] | null {
  const rec = records.find((r) => r.path === path);
  if (!rec || !rec.element) return null;
  if (rec.element.type !== ProtectedRoute) return null;
  const allowed = (rec.element.props as { allowedRoles?: AppRole[] }).allowedRoles;
  return allowed ?? [];
}

const records = collectRoutes(appRoutes);
// v13.343.1 — Fuente única: se importan los sets reales de la matriz en vez de
// duplicarlos aquí (el duplicado se desincronizó en el orden de los roles).

describe("routes/appRoutes — envoltura raíz", () => {
  it("la raíz envuelve el layout diferido con ProtectedRoute", async () => {
    const root = appRoutes as ReactElement;
    expect(isValidElement(root)).toBe(true);
    const wrapper = (root.props as RouteProps).element as ReactElement;
    expect(wrapper.type).toBe(ProtectedRoute);
    const inner = (wrapper.props as { children: ReactElement }).children;
    expect((wrapper.props as { allowedRoles?: AppRole[] }).allowedRoles).toBeUndefined();
    render(<Suspense fallback={<span data-testid="layout-pendiente" />}>{inner}</Suspense>);
    expect(screen.getByTestId("layout-pendiente")).toBeInTheDocument();
    expect(await screen.findByTestId("operational-layout")).toBeInTheDocument();
  });
});

describe("Integraciones de la empresa", () => {
  it.each(["/configuracion/integraciones", "/configuracion/integraciones/mcp"])(
    "%s admite los roles financieros sin herencia de plataforma ni auxiliar",
    (path) => {
      expect(getRolesFor(records, path)).toEqual(["admin", "admin_org", "contador", "tesorero"]);
      const route = records.find((record) => record.path === path);
      const props = route?.element?.props as { excludedRoles?: readonly AppRole[] } | undefined;
      expect(props?.excludedRoles).toEqual(["auxiliar_contable", "super_admin"]);
    },
  );
});

describe("routes/appRoutes — paths críticos presentes", () => {
  const CRITICAL_PATHS = [
    "/inicio", "/operaciones", "/embarques", "/embarques/nuevo",
    "/embarques/:id", "/embarques/:id/editar",
    "/facturacion", "/facturacion/:id", "/proformas/:id",
    // Módulo Compras unificado (v13.175.0)
    "/compras", "/compras/por-capturar", "/compras/por-aprobar", "/compras/por-pagar",
    "/compras/facturas", "/compras/pagos", "/compras/notas-credito",
    "/compras/proveedores", "/compras/proveedores/:id",
    "/compras/aging", "/compras/reportes", "/compras/conciliacion",
    // Legacy redirects (preservan querystring)
    "/cxp", "/cxp/por-capturar", "/cxp/por-pagar", "/proveedores", "/proveedores/:id",
    "/cobranza",
    "/tesoreria", "/tesoreria/cuentas", "/tesoreria/conciliacion", "/tesoreria/flujo",
    "/configuracion/integraciones", "/configuracion/integraciones/mcp",
    "/comisiones",
    "/costeo", "/costeo/tarifas", "/costeo/buscar", "/costeo/rutas",
    "/costeo/agentes", "/costeo/agentes-aduanales", "/costeo/navieras", "/costeo/demoras-venta", "/costeo/solicitudes",
    "/profit", "/profit/dashboard", "/profit/proyeccion",
    "/profit/estado-resultados", "/profit/presupuesto",
    "/clientes", "/clientes/:id",
    "/cotizaciones", "/cotizaciones/nueva", "/cotizaciones/nueva/tarifario",
    "/cotizaciones/:id", "/cotizaciones/:id/editar",
    "/dev/pdf-preview/cotizacion/:id",
    "/reportes", "/reportes/rentabilidad", "/rentabilidad",
    // VT-10: "/ayuda" se movió a publicRoutes (ruta pública, sin Layout).
    "/sentry", "/crm", "/bitacora",
    "/papelera", "/idempotencia", "/auditoria", "/usuarios", "/configuracion",
  ];

  it.each(CRITICAL_PATHS)("expone %s", (path) => {
    expect(records.map((r) => r.path)).toContain(path);
  });

  it("no introduce paths duplicados", () => {
    const paths = records.map((r) => r.path);
    const dups = paths.filter((p, i) => paths.indexOf(p) !== i);
    expect(dups).toEqual([]);
  });
});

describe("routes/appRoutes — gates de rol", () => {
  const CASES: Array<[string, AppRole[]]> = [
    ["/compras", COMPRAS_READ_ROLES],
    ["/compras/aging", COMPRAS_READ_ROLES],
    ["/compras/por-aprobar", ["super_admin", "admin_org", "admin", "contador"]],
    ["/compras/facturas", FINANCE_READ_ROLES],
    ["/compras/pagos", FINANCE_READ_ROLES],
    ["/compras/notas-credito", FINANCE_READ_ROLES],
    ["/compras/reportes", FINANCE_READ_ROLES],
    ["/compras/conciliacion", COMPRAS_READ_ROLES],
    ["/compras/por-pagar", ["admin", "super_admin", "admin_org", "contador", "tesorero", "gerente_visor"]],
    ["/cobranza", ["admin", "super_admin", "admin_org", "contador", "tesorero", "ejecutivo_cobranza", "gerente_operaciones", "gerente_visor", "gerente_comercial"]],
    ["/tesoreria", TESORERIA_READ_ROLES],
    ["/tesoreria/cuentas", TESORERIA_READ_ROLES],
    ["/tesoreria/conciliacion", TESORERIA_READ_ROLES],
    ["/tesoreria/flujo", TESORERIA_READ_ROLES],
    ["/profit/dashboard", PROFIT_READ_ROLES],
    ["/profit/presupuesto", PROFIT_READ_ROLES],
    ["/papelera", PAPELERA_ROLES],
    ["/idempotencia", IDEMPOTENCIA_ROLES],
    ["/auditoria", AUDITORIA_ROLES],
    ["/usuarios", ["admin", "admin_org", "super_admin"]],
    ["/configuracion", ["admin", "admin_org", "contador", "super_admin"]],
  ];

  it.each(CASES)("%s conserva allowedRoles exacto", (path, expected) => {
    const roles = getRolesFor(records, path);
    expect(roles).not.toBeNull();
    expect(roles).toEqual(expected);
  });

  it.each(["/embarques", "/embarques/nuevo", "/embarques/:id", "/embarques/:id/editar"])(
    "%s excluye explícitamente a vendedor (KAM)",
    (path) => {
      const roles = getRolesFor(records, path);
      expect(roles).not.toBeNull();
      expect(roles).not.toContain("vendedor");
      const rec = records.find((r) => r.path === path);
      const excluded = (rec?.element?.props as { excludedRoles?: AppRole[] } | undefined)?.excludedRoles;
      expect(excluded).toContain("vendedor");
    },
  );
});

describe("routes/appRoutes — redirecciones", () => {
  it.each([
    ["/costeo", "/costeo/tarifas"],
    ["/profit", "/profit/dashboard"],
    ["/reportes", "/reportes/rentabilidad"],
    ["/rentabilidad", "/reportes/rentabilidad"],
    ["/facturacion/por-emitir", "/proformas?estado=aceptada"],
  ])("%s redirige a %s con Navigate replace", (from, to) => {
    const rec = records.find((r) => r.path === from);
    expect(rec?.element).toBeTruthy();
    const props = rec!.element!.props as { to?: string; replace?: boolean };
    expect(props.to).toBe(to);
    expect(props.replace).toBe(true);
  });

  it.each([
    ["/cxp", "/compras/facturas"],
    ["/cxp/por-capturar", "/compras/por-capturar"],
    ["/cxp/por-pagar", "/compras/por-pagar"],
    ["/proveedores", "/compras/proveedores"],
  ])("%s redirige a %s preservando querystring", (from, to) => {
    const rec = records.find((r) => r.path === from);
    expect(rec?.element).toBeTruthy();
    expect(rec!.element!.type).toBe(RedirectPreserveSearch);
    const props = rec!.element!.props as { to?: string };
    expect(props.to).toBe(to);
  });
});

describe("routes/appRoutes — compatibilidad CRM", () => {
  it.each([
    ["leads", "/crm/empresas?estado=Lead"],
    ["prospectos", "/crm/empresas?estado=Prospecto"],
  ])("redirige /crm/%s a %s", (path, to) => {
    const rec = records.find((r) => r.path === path);
    expect(rec?.element?.type).toBe(Navigate);
    expect(rec?.element?.props).toMatchObject({ to, replace: true });
  });

  it("conserva la ficha /crm/leads/:id", () => {
    expect(records.find((r) => r.path === "leads/:id")?.element?.type).toBe(LeadDetalle);
  });
});
