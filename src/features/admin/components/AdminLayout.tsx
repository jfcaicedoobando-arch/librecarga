import { Suspense } from "react";
import { Outlet, useLocation } from "react-router";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AdminSidebar } from "./AdminSidebar";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import RouteLoadingFallback from "@/components/layout/RouteLoadingFallback";
import { BreadcrumbProvider } from "@/lib/contexts/BreadcrumbContext";
import { FeedbackButton } from "@/components/feedback/FeedbackButton";
import { PageContainer } from "@/components/shared/PageContainer";

export function AdminLayout() {
  const location = useLocation();
  return (
    <BreadcrumbProvider>
      <SidebarProvider>
        <div className="min-h-dvh flex w-full">
          <a
            href="#admin-main"
            className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-body-sm focus:shadow-overlay focus:outline-hidden focus:ring-2 focus:ring-ring"
          >
            Saltar al contenido principal
          </a>
          <AdminSidebar />
          <div className="flex-1 flex flex-col min-w-0">
            <header className="sticky top-0 z-header h-14 flex items-center border-b bg-card px-4 shrink-0 gap-3">
              <SidebarTrigger className="mr-1" aria-label="Alternar barra lateral" />
              <Breadcrumbs />
              <div className="ml-auto flex items-center gap-2">
                <FeedbackButton />
                <ThemeToggle />
              </div>
            </header>
            <main id="admin-main" tabIndex={-1} className="flex-1 overflow-auto focus:outline-hidden">
              <ErrorBoundary resetKey={location.pathname}>
                <Suspense fallback={<PageContainer><RouteLoadingFallback /></PageContainer>}>
                  <Outlet />
                </Suspense>
              </ErrorBoundary>
            </main>
          </div>
        </div>
      </SidebarProvider>
    </BreadcrumbProvider>
  );
}
