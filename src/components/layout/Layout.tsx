import { Suspense, useRef, useState } from "react";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { Outlet, useLocation } from "react-router";
import { GlobalSearch } from "@/features/search/components/GlobalSearch";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { PageContainer } from "@/components/shared/PageContainer";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import RouteLoadingFallback from "@/components/layout/RouteLoadingFallback";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { FeedbackButton } from "@/components/feedback/FeedbackButton";
import { NotificacionesPopover } from "@/components/layout/NotificacionesPopover";
import { useIsMobile } from "@/hooks/shared";
import { TenantContextBanner } from "@/components/layout/TenantContextBanner";
import { SeleccionaOrganizacion } from "@/components/layout/SeleccionaOrganizacion";
import { useOrganization } from "@/lib/contexts/OrganizationContext";
import { useScrollRestoreOnPathname } from "@/components/layout/useScrollRestoreOnPathname";


export function Layout() {
  const location = useLocation();
  // En tablet (<lg = 1024px) el sidebar arranca colapsado para liberar ancho útil.
  const [defaultOpen] = useState(() =>
    typeof window === "undefined" ? true : window.innerWidth >= 1024
  );

  const isMobile = useIsMobile();
  const { requiereSeleccionOrg, loading } = useOrganization();

  // Al cambiar de módulo/ruta volvemos arriba; query params dentro de la
  // misma ruta no mueven el scroll.
  const mainRef = useRef<HTMLElement>(null);
  useScrollRestoreOnPathname(mainRef);


  return (
    <SidebarProvider defaultOpen={defaultOpen}>
      <div className="min-h-dvh flex w-full">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-overlay focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-body focus:font-medium focus:text-primary-foreground focus:shadow-md focus:outline-hidden focus:ring-2 focus:ring-ring"
        >
          Saltar al contenido principal
        </a>
        <AppSidebar />
        <div className="flex-1 flex flex-col min-w-0">
          <header className="sticky top-0 z-header h-11 sm:h-12 flex items-center gap-2 sm:gap-3 border-b border-border/60 bg-card/95 px-3 sm:px-6 shrink-0 backdrop-blur-sm supports-[backdrop-filter]:bg-card/80">
            {isMobile ? (
              <SidebarTrigger className="shrink-0 h-11 w-11" />

            ) : (
              <Tooltip delayDuration={300}>
                <TooltipTrigger asChild>
                  <SidebarTrigger className="shrink-0" />
                </TooltipTrigger>
                <TooltipContent side="bottom" className="text-label">
                  Colapsar / expandir menú · <kbd className="ml-1 rounded bg-muted px-1 py-0.5 text-2xs font-mono">⌘B</kbd>
                </TooltipContent>
              </Tooltip>
            )}
            <div className="h-5 w-px bg-border shrink-0" aria-hidden />
            <Breadcrumbs />
            <div className="ml-auto flex items-center gap-0.5 sm:gap-2 shrink-0 [&_button[aria-label]:not([data-testid=global-search-trigger])]:h-11 [&_button[aria-label]:not([data-testid=global-search-trigger])]:w-11 sm:[&_button[aria-label]:not([data-testid=global-search-trigger])]:h-9 sm:[&_button[aria-label]:not([data-testid=global-search-trigger])]:w-9">
              <GlobalSearch />
              <NotificacionesPopover />
              <div className="hidden sm:contents">
                <FeedbackButton />
              </div>
              <ThemeToggle />
            </div>
          </header>
          <TenantContextBanner />
          <main id="main-content" tabIndex={-1} ref={mainRef} className="flex-1 overflow-auto focus:outline-hidden">
            <ErrorBoundary resetKey={location.pathname}>
              <Suspense fallback={<PageContainer><RouteLoadingFallback /></PageContainer>}>
                {/* RG6: mientras el contexto restaura el tenant del super
                    admin no se evalúa `requiereSeleccionOrg`; si no, la
                    pantalla de selección parpadea en cada recarga. */}
                {loading ? (
                  <PageContainer><RouteLoadingFallback /></PageContainer>
                ) : requiereSeleccionOrg ? (
                  <PageContainer><SeleccionaOrganizacion /></PageContainer>
                ) : (
                  <Outlet />
                )}
              </Suspense>
            </ErrorBoundary>
          </main>


        </div>
      </div>
    </SidebarProvider>
  );
}
