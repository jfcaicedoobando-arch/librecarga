import { signOutWithFeedback } from "@/lib/auth/signOutWithFeedback";
import { Outlet, useLocation, useNavigate } from "react-router";
import { useAuth } from "@/lib/contexts/AuthContext";
import { useBreadcrumbLabels } from "@/lib/contexts/BreadcrumbContext";
import { usePortalClienteName, usePortalOrgName, usePortalClientUsers } from "@/features/portal/hooks";
import { PortalSinCliente } from "./PortalSinCliente";
import { APP_VERSION } from "@/constants/appVersion";
import { PortalHeader } from "./layout/PortalHeader";
import { PortalBreadcrumbsBar } from "@/components/layout/portal/PortalBreadcrumbsBar";
import { PortalBottomNav } from "./layout/PortalBottomNav";
import { usePortalBreadcrumbs } from "@/features/portal/hooks/usePortalBreadcrumbs";
import { getActiveSectionLabel } from "./layout/portalNav";
import { ROUTES } from "@/constants/routes";
import { ListSkeleton } from "@/components/shared/states/ListSkeleton";
import { PageContainer } from "@/components/shared/PageContainer";
import { ErrorState } from "@/components/shared/states/ErrorState";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";

export default function PortalLayout() {
  const { signOut, user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { data: clienteName } = usePortalClienteName();
  const { data: orgName } = usePortalOrgName();
  const {
    data: clientUsers,
    isLoading: cargandoVinculo,
    isError: errorVinculo,
    refetch: reintentarVinculo,
  } = usePortalClientUsers();
  // UIB-09: "sin empresa" sólo cuando la consulta SÍ respondió con 0 filas;
  // un error de red no puede disfrazarse de cuenta no vinculada.
  const sinClienteVinculado =
    !cargandoVinculo && !errorVinculo && (clientUsers?.length ?? 0) === 0;
  const labels = useBreadcrumbLabels();
  const breadcrumbs = usePortalBreadcrumbs(location.pathname, labels);
  const activeSection = getActiveSectionLabel(location.pathname);

  const handleSignOut = () => signOutWithFeedback(signOut, () => navigate(ROUTES.PORTAL_LOGIN));

  const initials = clienteName
    ? clienteName.split(" ").map((w: string) => w[0]).join("").slice(0, 2).toUpperCase()
    : user?.email?.slice(0, 2).toUpperCase() ?? "?";

  return (
    <div className="min-h-dvh bg-background flex flex-col">
      <a
        href="#portal-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-body-sm focus:font-medium focus:text-foreground focus:shadow-raised focus:ring-2 focus:ring-ring"
      >
        Saltar al contenido principal
      </a>
      <PortalHeader
        pathname={location.pathname}
        orgName={orgName}
        activeSection={activeSection}
        initials={initials}
        clienteName={clienteName}
        email={user?.email}
        onSignOut={handleSignOut}
      />

      <div className="hidden sm:block">
        <PortalBreadcrumbsBar breadcrumbs={breadcrumbs} />
      </div>

      <main id="portal-main" tabIndex={-1} className="flex-1 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-6 focus:outline-hidden">
        <PageContainer noSpacing>
          {cargandoVinculo ? (
            <ListSkeleton rows={6} />
          ) : errorVinculo ? (
            <ErrorState
              title="No pudimos cargar tu cuenta"
              description="Revisa tu conexión e intenta de nuevo. Si el problema persiste, contacta a tu ejecutivo."
              onRetry={() => void reintentarVinculo()}
              className="my-10"
            />
          ) : sinClienteVinculado ? (
            <PortalSinCliente email={user?.email} onSignOut={handleSignOut} />
          ) : (
            <ErrorBoundary resetKey={location.pathname}>
              <Outlet />
            </ErrorBoundary>
          )}
        </PageContainer>
      </main>

      <footer className="hidden md:block border-t bg-card/40 mt-auto">
        <div className="max-w-screen-2xl mx-auto px-4 sm:px-6 py-3 flex flex-col sm:flex-row items-center justify-between gap-1 text-label text-muted-foreground">
          <span>
            © {new Date().getFullYear()} {orgName ?? "Libre Carga"} · Portal de Cliente
          </span>
          <span className="tabular-nums">v{APP_VERSION}</span>
        </div>
      </footer>

      <PortalBottomNav />
    </div>
  );
}
