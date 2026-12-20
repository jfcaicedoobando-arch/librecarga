import { useAuth } from "@/lib/contexts/AuthContext";
import { useAuditoriaCount } from "@/features/auditoria/hooks";
import { useAlertasPendingCount } from "@/features/admin/hooks";
import { useActividadesVencidasCount } from "@/features/crm/hooks/useCrmDashboard";
import { useSidebarAlerts } from "@/hooks/layout/useSidebarAlerts";
import { useCxpPendientesAprobacion, useCxpPorPagarCount, useEntrantesPorCapturarCount } from "@/features/cxp/hooks";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";
import {
  SIDEBAR_CRM_ITEMS,
  SIDEBAR_SISTEMA_ITEMS,
  SIDEBAR_ADMIN_ITEMS,
  SIDEBAR_SUPER_ADMIN_ITEMS,
} from "@/components/layout/sidebarItems";
import {
  ROLE_BUILDERS,
  buildAdmin,
  buildDefaultSections,
  filterSectionsByRole,
  type BuilderDeps,
  type SidebarSection,
} from "@/hooks/layout/sidebarRoleBuilders";

export type { SidebarSection } from "@/hooks/layout/sidebarRoleBuilders";

interface BadgeCounts {
  embarquesAlertas: number;
  facturasVencidas: number;
  cxpPorAprobar: number;
  cxpPorPagar: number;
  /** v13.502.0 — Documentos del buzón CxP esperando captura. */
  buzonPorCapturar: number;
  /** FIX 9.2 — desglose del badge compuesto de Embarques, para el tooltip. */
  embarquesHint?: string;
}

function patchSidebarBadges(sections: SidebarSection[], counts: BadgeCounts): SidebarSection[] {
  const {
    embarquesAlertas, facturasVencidas, cxpPorAprobar, cxpPorPagar, buzonPorCapturar, embarquesHint,
  } = counts;
  if (
    embarquesAlertas <= 0 && facturasVencidas <= 0 && cxpPorAprobar <= 0
    && cxpPorPagar <= 0 && buzonPorCapturar <= 0
  ) return sections;
  return sections.map((sec) => ({
    ...sec,
    items: sec.items.map((it) => {
      if (it.url === "/embarques" && embarquesAlertas > 0)
        return { ...it, badgeCount: embarquesAlertas, badgeHint: embarquesHint };
      if (it.url === "/facturacion" && facturasVencidas > 0)
        return { ...it, badgeCount: facturasVencidas, badgeHint: `${facturasVencidas} factura(s) vencida(s) por cobrar` };
      if (it.url === "/compras/por-aprobar" && cxpPorAprobar > 0)
        return { ...it, badgeCount: cxpPorAprobar, badgeHint: `${cxpPorAprobar} factura(s) de proveedor esperando aprobación` };
      if (it.url === "/compras/buzon" && buzonPorCapturar > 0)
        return {
          ...it,
          badgeCount: buzonPorCapturar,
          badgeHint: `${buzonPorCapturar} documento(s) por capturar en el buzón`,
        };
      if (it.url === "/compras/por-pagar" && cxpPorPagar > 0)
        return { ...it, badgeCount: cxpPorPagar, badgeHint: `${cxpPorPagar} factura(s) de proveedor por pagar` };
      return it;
    }),
  }));
}

export function useAppSidebarSections(): SidebarSection[] {
  const { role, effectiveRole } = useAuth();
  const rolActivo = effectiveRole ?? role;
  const canVerAuditoria =
    role === "super_admin" || effectiveRole === "admin" || effectiveRole === "admin_org";
  const isAdmin = effectiveRole === "admin" || effectiveRole === "admin_org" || role === "super_admin";
  const canVerCrm = hasRouteAccess(rolActivo, "/crm");
  const canVerCxpPorAprobar = hasRouteAccess(rolActivo, "/compras/por-aprobar");
  const canVerCxpPorPagar = hasRouteAccess(rolActivo, "/compras/por-pagar");
  const canVerBuzon = hasRouteAccess(rolActivo, "/compras/buzon");
  const { data: auditoriaCount = 0 } = useAuditoriaCount({ enabled: canVerAuditoria });
  const { count: alertasSistemaCount } = useAlertasPendingCount();
  const { data: crmVencidas = 0 } = useActividadesVencidasCount({ enabled: canVerCrm });
  const { embarquesDemora, facturasVencidas, garantiasAtoradas, adminPendientes } = useSidebarAlerts();
  const { data: cxpPorAprobar = 0 } = useCxpPendientesAprobacion({ enabled: canVerCxpPorAprobar });
  const { data: cxpPorPagar = 0 } = useCxpPorPagarCount({ enabled: canVerCxpPorPagar });
  const { data: buzonPorCapturar = 0 } = useEntrantesPorCapturarCount({ enabled: canVerBuzon });
  const embarquesAlertas = embarquesDemora + garantiasAtoradas + adminPendientes;
  // VB-19: el badge NO cuenta los embarques activos del encabezado de la
  // pantalla, sino los que requieren atención; el tooltip lo dice explícito
  // con el total primero y el desglose después.
  const embarquesHint =
    `${embarquesAlertas} embarque(s) requieren atención: ` +
    [
      `${embarquesDemora} con demora`,
      `${garantiasAtoradas} garantía(s) atorada(s)`,
      `${adminPendientes} con administrativos pendientes`,
    ].join(" · ");
  const badgeCounts: BadgeCounts = {
    embarquesAlertas,
    facturasVencidas,
    cxpPorAprobar,
    cxpPorPagar,
    buzonPorCapturar,
    embarquesHint,
  };

  const sistemaItems = SIDEBAR_SISTEMA_ITEMS.map((it) =>
    it.url === "/auditoria" ? { ...it, badgeCount: auditoriaCount } : it,
  );
  const superAdminItems = SIDEBAR_SUPER_ADMIN_ITEMS.map((it) =>
    it.url === "/admin" ? { ...it, badgeCount: alertasSistemaCount } : it,
  );
  const crmItems = SIDEBAR_CRM_ITEMS.map((it) =>
    it.url === "/crm" ? { ...it, badgeCount: crmVencidas } : it,
  );

  const deps: BuilderDeps = { crmItems, sistemaItems };
  const builder = effectiveRole ? ROLE_BUILDERS[effectiveRole] : undefined;
  const sections = builder ? builder(deps) : isAdmin ? buildAdmin(deps) : buildDefaultSections(deps);
  if (isAdmin) sections.push({ label: "Administración", items: SIDEBAR_ADMIN_ITEMS });
  if (role === "super_admin") sections.push({ label: "Super Admin", items: superAdminItems });
  const accessible = filterSectionsByRole(sections, rolActivo);
  return patchSidebarBadges(accessible, badgeCounts).filter((sec) => sec.items.length > 0);
}
