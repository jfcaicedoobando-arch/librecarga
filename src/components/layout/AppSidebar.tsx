import { signOutWithFeedback } from "@/lib/auth/signOutWithFeedback";
import { memo, forwardRef } from "react";
import { useTheme } from "@/lib/contexts/ThemeContext";
import { BrandLockup } from "@/components/layout/BrandLockup";
import { useLocation } from "react-router";
import { useAuth } from "@/lib/contexts/AuthContext";


import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarFooter,
  useSidebar,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useCopyText } from "@/hooks/shared";
import { APP_VERSION } from "@/constants/appVersion";
import { OrgSwitcher } from "@/components/layout/OrgSwitcher";
import { OrgBadge } from "@/components/layout/OrgBadge";
import { SidebarGroupBlock } from "@/components/layout/SidebarGroupBlock";
import { SidebarUserMenu } from "@/components/layout/SidebarUserMenu";
import { useAppSidebarSections } from "@/hooks/layout";
import { useSidebarCollapse } from "@/hooks/layout";
import { useDesbordamientoVertical } from "@/hooks/layout";

import { obtenerEtiquetaRol } from "@/features/admin/domain/roles/roleCatalog";


function computeUserInitials(email: string | undefined): string {
  return (email ?? "?")
    .split("@")[0]
    .split(/[._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() ?? "")
    .join("") || "?";
}

function computeRoleLabel(effectiveRole: string | null | undefined): string {
  // R-13: usar el catálogo de roles en vez de capitalizar el enum a mano
  // ("Ejecutivo_pricing" → "Ejecutivo pricing").
  if (!effectiveRole) return "";
  return obtenerEtiquetaRol(effectiveRole);
}


const AppSidebarBase = forwardRef<HTMLDivElement>(function AppSidebarBase(_props, ref) {
  const { state, isMobile } = useSidebar();
  const collapsed = !isMobile && state === "collapsed";
  const { pathname } = useLocation();
  const { user, effectiveRole, signOut } = useAuth();
  
  const { theme, toggleTheme } = useTheme();
  const sections = useAppSidebarSections();
  const { isCollapsed: isSectionCollapsed, toggle: toggleSection } = useSidebarCollapse();
  const { ref: railRef, estado: estadoRail } = useDesbordamientoVertical<HTMLDivElement>();


  const userInitials = computeUserInitials(user?.email ?? undefined);
  const roleLabel = computeRoleLabel(effectiveRole);
  // VB-25: la versión del pie es copiable (útil al levantar tickets de soporte).
  const copy = useCopyText();
  const copiarVersion = () =>
    void copy(`v${APP_VERSION}`, {
      successMessage: `Versión v${APP_VERSION} copiada`,
      errorTitle: "No se pudo copiar la versión",
      method: "AppSidebar.copiarVersion",
    });

  return (
    <Sidebar ref={ref} collapsible="icon">
      <SidebarHeader className="h-16 shrink-0 border-b border-sidebar-border flex items-center px-4 py-0 group-data-[collapsible=icon]:px-2">
        <div className={cn("flex items-center w-full", collapsed && "justify-center")}>
          <BrandLockup
            variant={collapsed ? "icon" : "horizontal"}
            size="sm"
            subtitle={collapsed ? undefined : "Plataforma para agentes de carga"}
          />
        </div>
      </SidebarHeader>

      {/* B20 (v13.823.379): en modo icono el riel mide 3rem; con `px-2` los
          botones de 36px quedaban recortados al aparecer el scrollbar vertical.
          Sin padding horizontal y centrados, caben completos en 1280x720 sin
          scrollbar horizontal. El modo expandido no cambia. */}
      <SidebarContent
        ref={railRef}
        className="relative px-2 py-4 group-data-[collapsible=icon]:px-0 group-data-[collapsible=icon]:py-1 group-data-[collapsible=icon]:gap-1 group-data-[collapsible=icon]:items-center [scrollbar-width:thin] [scrollbar-color:hsl(var(--sidebar-foreground)/0.3)_transparent]"
      >
        {estadoRail.hayArriba && (
          <div
            data-testid="rail-scroll-arriba"
            aria-hidden="true"
            className="pointer-events-none sticky top-0 z-10 -mt-2 h-4 shrink-0 bg-linear-to-b/srgb from-sidebar to-transparent"
          />
        )}
        <div
          className={cn(
            "space-y-2 shrink-0",
            collapsed ? "mb-1 px-0 w-full flex flex-col items-center" : "mb-2 px-2",
          )}
        >
          <OrgSwitcher collapsed={collapsed} />
          <OrgBadge collapsed={collapsed} />
        </div>

        {sections.map((section, i) => (
          <SidebarGroupBlock
            key={section.label}
            label={section.label}
            items={section.items}
            collapsed={collapsed}
            pathname={pathname}
            role={effectiveRole}
            isSectionCollapsed={isSectionCollapsed(section.label)}
            onToggleSection={toggleSection}
            esUltimoGrupo={i === sections.length - 1}
          />
        ))}
        {/* VB-49: pista de desplazamiento cuando hay accesos fuera de la vista
            (típico en 1280x720 con el menú colapsado). */}
        {estadoRail.hayAbajo && (
          <div
            data-testid="rail-scroll-abajo"
            aria-hidden="true"
            className="pointer-events-none sticky bottom-0 -mb-2 h-4 shrink-0 bg-linear-to-t/srgb from-sidebar to-transparent"
          />
        )}
      </SidebarContent>


      <SidebarFooter className="shrink-0 border-t border-sidebar-border p-3 space-y-2 group-data-[collapsible=icon]:p-2">
        {user && (
          <SidebarUserMenu
            email={user.email ?? ""}
            displayName={(user.user_metadata?.full_name as string | undefined) ?? null}
            initials={userInitials}
            roleLabel={roleLabel}
            collapsed={collapsed}
            theme={theme}
            onToggleTheme={toggleTheme}
            onSignOut={() => { void signOutWithFeedback(signOut); }}
          />
        )}
        {!collapsed && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={copiarVersion}
                aria-label={`Versión ${APP_VERSION}, clic para copiar`}
                className="min-h-11 md:min-h-0 text-label text-sidebar-foreground/75 tabular-nums px-1 transition-colors hover:text-sidebar-foreground cursor-copy focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-sidebar-ring"
              >
                v{APP_VERSION}
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">
              Versión {APP_VERSION} · clic para copiar
            </TooltipContent>
          </Tooltip>
        )}
      </SidebarFooter>
    </Sidebar>
  );
});

export const AppSidebar = memo(AppSidebarBase);
