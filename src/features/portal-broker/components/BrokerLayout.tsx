/**
 * Layout del Portal de Brokers: encabezado con marca, correo y salida.
 */
import { Link, NavLink, Outlet, useNavigate } from "react-router";
import { Building2, LogOut, Search, Wallet } from "lucide-react";
import { useAuth } from "@/lib/contexts/AuthContext";
import { BrandLockup } from "@/components/layout/BrandLockup";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { Button } from "@/components/ui/button";
import { PageContainer } from "@/components/shared/PageContainer";
import { signOutWithFeedback } from "@/lib/auth/signOutWithFeedback";

const BROKER_NAV_ITEMS = [
  { to: "/broker", label: "Mis empresas", icon: Building2, end: true },
  { to: "/broker/consultar", label: "Consultar empresa", icon: Search, end: false },
  { to: "/broker/comisiones", label: "Comisiones", icon: Wallet, end: false },
];

export default function BrokerLayout() {
  const { signOut, user } = useAuth();
  const navigate = useNavigate();
  const salir = () => signOutWithFeedback(signOut, () => navigate("/login"));

  return (
    <div className="min-h-dvh bg-background flex flex-col">
      <a
        href="#broker-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-body-sm focus:font-medium focus:text-foreground focus:shadow-raised focus:ring-2 focus:ring-ring"
      >
        Saltar al contenido principal
      </a>
      <header className="border-b bg-card sticky top-0 z-50 shadow-card">
        <div className="max-w-screen-2xl mx-auto grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-4 py-2 sm:px-6 lg:flex lg:h-16 lg:justify-between">
          <Link
            to="/broker"
            className="flex items-center min-w-0 min-h-11 rounded-md focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            <BrandLockup variant="horizontal" size="sm" subtitle="Portal de Brokers" />
          </Link>
          <nav className="col-span-2 row-start-2 flex flex-wrap items-center gap-1 lg:flex-nowrap" aria-label="Portal de Brokers">
            {BROKER_NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  `inline-flex items-center gap-2 rounded-lg px-3 py-2 text-body-sm whitespace-nowrap min-h-11 lg:min-h-9 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring ${
                    isActive
                      ? "bg-accent/15 text-accent font-semibold"
                      : "text-muted-foreground font-medium hover:text-foreground hover:bg-muted"
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {label}
              </NavLink>
            ))}
          </nav>
          <div className="col-start-2 row-start-1 flex items-center gap-1.5 sm:gap-2">
            {user?.email && (
              <span className="hidden md:inline text-body-sm text-muted-foreground truncate max-w-[220px]">
                {user.email}
              </span>
            )}
            <ThemeToggle />
            <Button variant="ghost" size="sm" onClick={salir} className="min-h-11 lg:min-h-9 gap-1.5">
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Salir</span>
            </Button>
          </div>
        </div>
      </header>
      <main id="broker-main" className="flex-1">
        <PageContainer>
          <Outlet />
        </PageContainer>
      </main>
    </div>
  );
}
