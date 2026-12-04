import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { SIDEBAR_CRM_ITEMS, SIDEBAR_SISTEMA_ITEMS } from "@/components/layout/sidebarItems";
import { ROLE_BUILDERS } from "@/hooks/layout";
import { ALTA_CLIENTES } from "@/lib/access/permissionMatrix";
import {
  PROFIT_READ_ROLES,
  PROFORMAS_READ_ROLES,
  getRouteRoles,
  hasRouteAccess,
} from "@/lib/access/roleRouteMatrix";
import { anyRoleSatisfies } from "@/lib/auth/roleHierarchy";
import { TABS_FINANCIERAS_RESTRINGIDAS_EMBARQUE } from "@/lib/access/permissionMatrix.finanzas";

const ROOT = resolve(process.cwd());
const leer = (rel: string) => readFileSync(resolve(ROOT, rel), "utf8");
const deps = { crmItems: SIDEBAR_CRM_ITEMS, sistemaItems: SIDEBAR_SISTEMA_ITEMS };

describe("Fase 2 · Matriz de permisos y visibilidad por rol", () => {
  describe("1. Coordinador Logístico", () => {
    it("oculta Ventas (CxC), Facturación, Tesorería y Compras (CxP) en sidebar", () => {
      const secciones = ROLE_BUILDERS.coordinador_logistico(deps);
      const labels = secciones.map((s) => s.label);
      const urls = secciones.flatMap((s) => s.items.map((i) => i.url));

      expect(labels).not.toContain("Ventas (CxC)");
      expect(labels).not.toContain("Dinero");
      expect(labels).not.toContain("Compras (CxP)");
      expect(urls).not.toContain("/facturacion");
      expect(urls.some((u) => u.startsWith("/tesoreria"))).toBe(false);
      expect(urls.some((u) => u.startsWith("/compras"))).toBe(false);
      expect(urls).toContain("/clientes");
      expect(urls).toContain("/proformas");
    });

    it("bloquea Facturación, Tesorería y Compras en guardas de ruta y matriz", () => {
      const bloqueadas = [
        "/facturacion",
        "/facturacion/por-emitir",
        "/facturacion/:id",
        "/tesoreria",
        "/compras",
      ] as const;

      for (const ruta of bloqueadas) {
        expect(hasRouteAccess("coordinador_logistico", ruta)).toBe(false);
        expect(anyRoleSatisfies(getRouteRoles(ruta), "coordinador_logistico")).toBe(false);
      }
      expect(PROFORMAS_READ_ROLES).toContain("coordinador_logistico");
    });

    it("oculta alta/importación de clientes, KPI de profit y pestañas financieras del embarque", () => {
      expect(ALTA_CLIENTES).not.toContain("coordinador_logistico");
      expect(PROFIT_READ_ROLES).not.toContain("coordinador_logistico");

      const opsSrc = leer("src/features/operaciones/routes/Operaciones.tsx");
      expect(opsSrc).toContain("PROFIT_READ_ROLES");
      expect(opsSrc).toContain("puedeVerUtilidad &&");

      const tabsSrc = leer("src/features/embarques/components/EmbarqueDetalleTabs.tsx");
      expect(tabsSrc).toContain('role !== "coordinador_logistico"');
      expect(TABS_FINANCIERAS_RESTRINGIDAS_EMBARQUE.has("conciliacion")).toBe(true);
      expect(TABS_FINANCIERAS_RESTRINGIDAS_EMBARQUE.has("pnl")).toBe(true);
    });
  });

  describe("2. Gerente de Operaciones", () => {
    it("oculta Dinero / Tesorería, Cuentas bancarias, Conciliación bancaria y Pagos programados", () => {
      const secciones = ROLE_BUILDERS.gerente_operaciones(deps);
      const labels = secciones.map((s) => s.label);
      const urls = secciones.flatMap((s) => s.items.map((i) => i.url));

      expect(labels).not.toContain("Dinero");
      const rutasTesoreria = [
        "/tesoreria",
        "/tesoreria/cuentas",
        "/tesoreria/conciliacion",
        "/tesoreria/pagos-programados",
      ] as const;
      for (const ruta of rutasTesoreria) {
        expect(urls).not.toContain(ruta);
        expect(hasRouteAccess("gerente_operaciones", ruta)).toBe(false);
        expect(anyRoleSatisfies(getRouteRoles(ruta), "gerente_operaciones")).toBe(false);
      }
    });
  });

  describe("3. KAM (vendedor)", () => {
    it("apunta Solicitudes de pricing directo a /costeo/tarifas?tab=bandeja", () => {
      const secciones = ROLE_BUILDERS.vendedor(deps);
      const costeo = secciones.find((s) => s.label === "Costeo");
      const item = costeo?.items.find((i) => i.title === "Solicitudes de pricing");
      expect(item?.url).toBe("/costeo/tarifas?tab=bandeja");
      expect(hasRouteAccess("vendedor", item!.url)).toBe(true);
    });

    it("oculta botones de alta/importación de tarifas de costeo en CosteoTarifas", () => {
      const src = leer("src/features/costeo/routes/CosteoTarifas.tsx");
      expect(src).toContain('role !== "vendedor"');
      expect(src).toContain("puedeAltaTarifas ?");
    });

    it("alinea enlaces de /inicio con rutas accesibles para KAM (/operaciones)", () => {
      const dashSrc = leer("src/features/dashboard/routes/Dashboard.tsx");
      const timelineSrc = leer("src/features/dashboard/components/statusCards/TimelineEstadosCard.tsx");
      const alertasSrc = leer("src/features/dashboard/components/AlertasDemoraCard.tsx");
      const arribosSrc = leer("src/features/dashboard/components/ProximosArribosCard.tsx");

      expect(dashSrc).toContain('effectiveRole === "vendedor" ? "/operaciones" : "/embarques"');
      expect(timelineSrc).toContain('rutaEmbarques === "/embarques"');
      expect(alertasSrc).toContain('rutaVerMas === "/operaciones"');
      expect(arribosSrc).toContain('rutaVerMas === "/operaciones"');
    });

    it("mantiene Etapa * sólo lectura con aviso y bloquea Margen esperado (%) en edición para KAM", () => {
      const dialogSrc = leer("src/features/crm/components/NuevaOportunidadDialog.tsx");
      const fieldsSrc = leer("src/features/crm/components/nuevaOportunidad/OportunidadFormFields.tsx");
      const metasSrc = leer("src/features/crm/components/nuevaOportunidad/OportunidadMetasFields.tsx");

      expect(dialogSrc).toContain("margenBloqueado");
      expect(dialogSrc).toContain('"gerente_comercial"');
      expect(fieldsSrc).toContain("La etapa se cambia desde el tablero o detalle del pipeline.");
      expect(metasSrc).toContain("disabled={margenBloqueado}");
      expect(metasSrc).toContain("readOnly={margenBloqueado}");
    });
  });
});
