import { signOutWithFeedback } from "@/lib/auth/signOutWithFeedback";
import { Link, Outlet, useLocation, useNavigate } from "react-router";
import { useEffect, useMemo } from "react";
import { Ship, FileSpreadsheet, ShieldCheck, LayoutDashboard, User, Building2 } from "lucide-react";
import { useAuth } from "@/lib/contexts/AuthContext";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { BrandLockup } from "@/components/layout/BrandLockup";
import { FeedbackButton } from "@/components/feedback/FeedbackButton";
import { APP_VERSION } from "@/constants/appVersion";
import { useAgenteContext } from "@/features/portal-agente/hooks";
import { PortalUserMenu } from "@/components/layout/portal/PortalUserMenu";
import { PortalBreadcrumbsBar, type PortalCrumb } from "@/components/layout/portal/PortalBreadcrumbsBar";
import { useBreadcrumbLabels } from "@/lib/contexts/BreadcrumbContext";
import { PageContainer } from "@/components/shared/PageContainer";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { Hint } from "@/components/shared/Hint";
import { buildDocumentTitle } from "@/hooks/shared/useDocumentTitle";
import { ROUTES } from "@/constants/routes";

const NAV = [
  { label: "Inicio", href: "/agente", icon: LayoutDashboard },
  { label: "Tarifas", href: "/agente/tarifas", icon: FileSpreadsheet },
  { label: "Garantías", href: "/agente/garantias", icon: ShieldCheck },
  { label: "Embarques", href: "/agente/embarques", icon: Ship },
  { label: "Perfil", href: "/agente/perfil", icon: User },
];

const AGENTE_BREADCRUMB_MAP: Record<string, string> = {
  "/agente": "Inicio",
  "/agente/tarifas": "Tarifas",
  "/agente/garantias": "Garantías",
  "/agente/embarques": "Embarques",
  "/agente/perfil": "Perfil",
};

function isActive(href: string, pathname: string) {
  return href === "/agente" ? pathname === "/agente" : pathname.startsWith(href);
}

function computeInitials(source: string): string {
  return source.split(" ").map((w) => w[0]).filter(Boolean).join("").slice(0, 2).toUpperCase() || "?";
}

function useAgenteBreadcrumbs(pathname: string, labels: Record<string, string>): PortalCrumb[] {
  return useMemo(() => {
    const parts = pathname.split("/").filter(Boolean);
    const crumbs: PortalCrumb[] = [];
    if (parts[0] === "agente") {
      crumbs.push({ label: "Inicio", href: "/agente" });
      if (parts.length >= 2) {
        const section = `/agente/${parts[1]}`;
        const sectionLabel = AGENTE_BREADCRUMB_MAP[section];
        if (sectionLabel) crumbs.push({ label: sectionLabel, href: section });
      }
      if (parts.length >= 3) {
        const idSeg = parts[2];
        crumbs.push({ label: labels[idSeg] ?? "Detalle", href: pathname });
      }
    }
    return crumbs;
  }, [pathname, labels]);
}

export default function AgenteLayout() {
  const { signOut, user } = useAuth();
  const { data: ctx } = useAgenteContext();
  const location = useLocation();
  useEffect(() => {
    if (location.pathname === "/agente" || document.title === buildDocumentTitle("Iniciar sesión")) document.title = buildDocumentTitle("Portal agente");
  }, [location.pathname]);
  const navigate = useNavigate();
  const labels = useBreadcrumbLabels();
  const breadcrumbs = useAgenteBreadcrumbs(location.pathname, labels);

  const handleSignOut = () => signOutWithFeedback(signOut, () => navigate("/login"));

  const nombreParaIniciales = ctx?.agenteNombre ?? user?.email ?? "";
  const initials = computeInitials(nombreParaIniciales);

  const orgName = ctx?.organizacionNombre ?? null;

  return (
    <div className="min-h-dvh bg-background flex flex-col">
      <a
        href="#agente-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-body-sm focus:font-medium focus:text-foreground focus:shadow-raised focus:ring-2 focus:ring-ring"
      >
        Saltar al contenido principal
      </a>
      <header className="border-b bg-card sticky top-0 z-header shadow-card">
        <div className="max-w-screen-2xl mx-auto px-4 sm:px-6 flex items-center justify-between h-14 sm:h-16 gap-2">
          <Link to="/agente" className="flex items-center min-w-0 xl:max-w-[260px] rounded-md focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
            <span className="hidden xl:flex min-w-0">
              <BrandLockup
                variant="horizontal"
                size="sm"
                subtitle={ctx?.agenteNombre ? `Portal Agente · ${ctx.agenteNombre}` : "Portal del Agente"}
              />
            </span>
            <span className="xl:hidden">
              <BrandLockup variant="icon" size="sm" />
            </span>
          </Link>

          <nav aria-label="Portal del agente" className="hidden xl:flex items-center gap-1 shrink-0">
            {NAV.map((item) => {
              const active = isActive(item.href, location.pathname);
              return (
                <Link
                  key={item.href}
                  to={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg text-body font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring ${
                    active
                      ? "bg-accent/10 text-accent"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted"
                  }`}
                >
                  <item.icon className="size-4" />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {orgName && (
              <Hint label={orgName}>
                <span className="hidden sm:inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-muted/60 text-label font-medium text-foreground max-w-[200px]">
                  <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                  <span className="truncate">{orgName}</span>
                </span>
              </Hint>
            )}
            <ThemeToggle />
            <div className="hidden sm:contents">
              <FeedbackButton />
            </div>
            <PortalUserMenu
              initials={initials}
              clienteName={ctx?.agenteNombre ?? null}
              email={user?.email ?? null}
              onSignOut={handleSignOut}
              // VT-17: sin esta prop "Mi perfil" apuntaba al portal cliente
              // (/portal/perfil) y el guard de cliente rebotaba al agente.
              perfilRoute={ROUTES.AGENTE_PERFIL}
            />
          </div>
        </div>

        <nav aria-label="Portal del agente" className="xl:hidden border-t bg-card/80 px-2 py-1 flex items-center gap-1 overflow-x-auto [mask-image:linear-gradient(to_right,black_0,black_calc(100%-20px),transparent_100%)]">
          {NAV.map((item) => {
            const active = isActive(item.href, location.pathname);
            return (
              <Link
                key={item.href}
                to={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-1.5 min-h-11 px-3 py-2 rounded text-label font-medium whitespace-nowrap focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring ${
                  active ? "bg-accent/10 text-accent" : "text-muted-foreground"
                }`}
              >
                <item.icon className="h-3.5 w-3.5" aria-hidden="true" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>

      {orgName && (
        <div className="sm:hidden border-b bg-muted/30 px-4 py-1.5 flex items-center gap-1.5 text-label text-muted-foreground">
          <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate font-medium text-foreground">{orgName}</span>
        </div>
      )}

      <div className="hidden sm:block">
        <PortalBreadcrumbsBar breadcrumbs={breadcrumbs} />
      </div>

      <main id="agente-main" tabIndex={-1} className="flex-1 focus:outline-hidden">
        <PageContainer noSpacing>
          <ErrorBoundary resetKey={location.pathname}>
            <Outlet />
          </ErrorBoundary>
        </PageContainer>
      </main>

      <footer className="border-t bg-card/40 mt-auto">
        <div className="max-w-screen-2xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between text-label text-muted-foreground">
          <span>© {new Date().getFullYear()} {orgName ?? "Libre Carga"} · Portal del Agente</span>
          <span className="tabular-nums">v{APP_VERSION}</span>
        </div>
      </footer>
    </div>
  );
}
