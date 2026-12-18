import { Ship, ClipboardList, Receipt, LayoutDashboard, User, Wallet, Warehouse, type LucideIcon } from "lucide-react";
import { ROUTES } from "@/constants/routes";

export interface PortalNavItem {
  label: string;
  href: string;
  icon: LucideIcon;
}

export const PORTAL_NAV_ITEMS: PortalNavItem[] = [
  { label: "Inicio", href: ROUTES.PORTAL, icon: LayoutDashboard },
  { label: "Embarques", href: ROUTES.PORTAL_EMBARQUES, icon: Ship },
  { label: "Almacenaje", href: ROUTES.PORTAL_ALMACENAJE, icon: Warehouse },
  { label: "Cotizaciones", href: ROUTES.PORTAL_COTIZACIONES, icon: ClipboardList },
  { label: "Facturas", href: ROUTES.PORTAL_FACTURAS, icon: Receipt },
  { label: "Perfil", href: ROUTES.PORTAL_PERFIL, icon: User },
];

export const PORTAL_DESKTOP_NAV_ITEMS: PortalNavItem[] = [
  { label: "Inicio", href: ROUTES.PORTAL, icon: LayoutDashboard },
  { label: "Embarques", href: ROUTES.PORTAL_EMBARQUES, icon: Ship },
  { label: "Almacenaje", href: ROUTES.PORTAL_ALMACENAJE, icon: Warehouse },
  { label: "Cotizaciones", href: ROUTES.PORTAL_COTIZACIONES, icon: ClipboardList },
  { label: "Facturas", href: ROUTES.PORTAL_FACTURAS, icon: Receipt },
  { label: "Estado de cuenta", href: ROUTES.PORTAL_ESTADO_CUENTA, icon: Wallet },
  { label: "Perfil", href: ROUTES.PORTAL_PERFIL, icon: User },
];

export const PORTAL_BREADCRUMB_MAP: Record<string, string> = {
  [ROUTES.PORTAL]: "Inicio",
  [ROUTES.PORTAL_EMBARQUES]: "Embarques",
  [ROUTES.PORTAL_ALMACENAJE]: "Almacenaje",
  [ROUTES.PORTAL_COTIZACIONES]: "Cotizaciones",
  [ROUTES.PORTAL_FACTURAS]: "Facturas",
  [ROUTES.PORTAL_ESTADO_CUENTA]: "Estado de cuenta",
  [ROUTES.PORTAL_PERFIL]: "Perfil",
};

export function getActiveSectionLabel(pathname: string): string | null {
  if (pathname === ROUTES.PORTAL) return "Inicio";
  for (const item of PORTAL_DESKTOP_NAV_ITEMS) {
    if (item.href !== ROUTES.PORTAL && pathname.startsWith(item.href)) return item.label;
  }
  return null;
}

export function isPortalNavItemActive(href: string, pathname: string): boolean {
  return href === ROUTES.PORTAL ? pathname === ROUTES.PORTAL : pathname.startsWith(href);
}
