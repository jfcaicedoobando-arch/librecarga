/**
 * Layout del Portal de Brokers: encabezado con marca, navegación, migas,
 * menú de usuario, feedback y pie con versión (paridad con Cliente y Agente).
 */
import { useMemo, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { Building2, Search, Wallet } from "lucide-react";
import { useAuth } from "@/lib/contexts/AuthContext";
import { BrandLockup } from "@/components/layout/BrandLockup";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { FeedbackButton } from "@/components/feedback/FeedbackButton";
import { PortalUserMenu } from "@/components/layout/portal/PortalUserMenu";
import { PortalBreadcrumbsBar, type PortalCrumb } from "@/components/layout/portal/PortalBreadcrumbsBar";
import { PageContainer } from "@/components/shared/PageContainer";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { CambiarPasswordDialog } from "@/components/shared/dialogs/CambiarPasswordDialog";
import { HorizontalScrollFades } from "@/components/shared/dataTable/HorizontalScrollFades";
import { useHorizontalScrollEdges } from "@/components/shared/dataTable/useHorizontalScrollEdges";
import { APP_VERSION } from "@/constants/appVersion";
import { signOutWithFeedback } from "@/lib/auth/signOutWithFeedback";
import { useBrokerOrganizaciones } from "../hooks/useBrokerPortal";

const BROKER_NAV_ITEMS = [
  { to: "/broker", label: "Mis empresas", icon: Building2, end: true },
  { to: "/broker/consultar", label: "Consultar empresa", icon: Search, end: false },
  { to: "/broker/comisiones", label: "Comisiones", icon: Wallet, end: false },
];

const BROKER_BREADCRUMB_MAP: Record<string, string> = {
  "/broker": "Mis empresas",
  "/broker/consultar": "Consultar empresa",
  "/broker/comisiones": "Comisiones",
};

function useBrokerBreadcrumbs(pathname: string): PortalCrumb[] {
  return useMemo(() => {
    const crumbs: PortalCrumb[] = [{ label: "Mis empresas", href: "/broker" }];
    const sectionLabel = BROKER_BREADCRUMB_MAP[pathname];
    if (pathname !== "/broker" && sectionLabel) {
      crumbs.push({ label: sectionLabel, href: pathname });
    }
    return crumbs;
  }, [pathname]);
}

function computeInitials(source: string): string {
  const parts = source.split(/[\s.@]+/).filter(Boolean);
  return parts.map((p) => p[0]).join("").slice(0, 2).toUpperCase() || "?";
}

export default function BrokerLayout() {
  const { signOut, user } = useAuth();
  const { data: orgs } = useBrokerOrganizaciones();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const breadcrumbs = useBrokerBreadcrumbs(pathname);
  const [cambiarPassOpen, setCambiarPassOpen] = useState(false);
  const { ref: navRef, atStart, atEnd, overflowing } = useHorizontalScrollEdges<HTMLElement>();
  const salir = () => signOutWithFeedback(signOut, () => navigate("/login"));
  const initials = computeInitials(user?.user_metadata?.full_name ?? user?.email ?? "");
  const orgName = orgs?.length === 1 ? orgs[0].organizacion : null;

  return (
    <div className="min-h-dvh bg-background flex flex-col">
      <a
        href="#broker-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-body-sm focus:font-medium focus:text-foreground focus:shadow-raised focus:ring-2 focus:ring-ring"
      >
        Saltar al contenido principal
      </a>
      <header className="border-b bg-card sticky top-0 z-header shadow-card">
        <div className="max-w-screen-2xl mx-auto grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-4 py-2 sm:px-6 lg:flex lg:h-16 lg:justify-between">
          <Link
            to="/broker"
            className="flex items-center min-w-0 min-h-11 rounded-md focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            <BrandLockup variant="horizontal" size="sm" subtitle="Portal de Brokers" />
          </Link>
          <div className="relative col-span-2 row-start-2 min-w-0 lg:col-auto lg:row-auto">
            <nav ref={navRef} className="flex flex-nowrap items-center gap-1 overflow-x-auto whitespace-nowrap" aria-label="Portal de Brokers">
              {BROKER_NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    `inline-flex items-center gap-2 rounded-lg px-3 py-2 text-body whitespace-nowrap min-h-11 lg:min-h-9 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring ${
                      isActive
                        ? "bg-accent/10 text-accent font-medium"
                        : "text-muted-foreground font-medium hover:text-foreground hover:bg-muted"
                    }`
                  }
                >
                  <Icon className="size-4 shrink-0" aria-hidden="true" />
                  {label}
                </NavLink>
              ))}
            </nav>
            <HorizontalScrollFades overflowing={overflowing} atStart={atStart} atEnd={atEnd} />
          </div>
          <div className="col-start-2 row-start-1 flex items-center gap-1 sm:gap-2 shrink-0">
            <ThemeToggle />
            <div className="hidden sm:contents">
              <FeedbackButton />
            </div>
            <PortalUserMenu
              initials={initials}
              clienteName={user?.user_metadata?.full_name ?? null}
              email={user?.email ?? null}
              onSignOut={salir}
              onChangePassword={() => setCambiarPassOpen(true)}
            />
          </div>
        </div>
      </header>
      <div className="hidden sm:block">
        <PortalBreadcrumbsBar breadcrumbs={breadcrumbs} />
      </div>
      <main id="broker-main" tabIndex={-1} className="flex-1 focus:outline-hidden">
        <PageContainer noSpacing>
          <ErrorBoundary resetKey={pathname}>
            <Outlet />
          </ErrorBoundary>
        </PageContainer>
      </main>
      <footer className="border-t bg-card/40 mt-auto">
        <div className="max-w-screen-2xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between text-label text-muted-foreground">
          <span>© {new Date().getFullYear()} {orgName ?? "Libre Carga"} · Portal de Brokers</span>
          <span className="tabular-nums">v{APP_VERSION}</span>
        </div>
      </footer>
      <CambiarPasswordDialog
        open={cambiarPassOpen}
        onOpenChange={setCambiarPassOpen}
        method="BROKER_CAMBIAR_PASSWORD"
      />
    </div>
  );
}
