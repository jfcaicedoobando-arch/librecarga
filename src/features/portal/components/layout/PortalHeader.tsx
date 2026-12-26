import { Link } from "react-router";
import { BrandLockup } from "@/components/layout/BrandLockup";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { PORTAL_DESKTOP_NAV_ITEMS, isPortalNavItemActive } from "./portalNav";
import { PortalUserMenu } from "@/components/layout/portal/PortalUserMenu";
import { ROUTES } from "@/constants/routes";
import { PortalNotificationsBell } from "./PortalNotificationsBell";
import { FeedbackButton } from "@/components/feedback/FeedbackButton";

interface Props {
  pathname: string;
  orgName?: string | null;
  activeSection: string | null;
  initials: string;
  clienteName?: string | null;
  email?: string | null;
  onSignOut: () => void;
}

export function PortalHeader({
  pathname,
  orgName,
  activeSection,
  initials,
  clienteName,
  email,
  onSignOut,
}: Props) {
  return (
    <header className="border-b bg-card sticky top-0 z-header shadow-card">
      <div className="max-w-screen-2xl mx-auto px-4 sm:px-6 flex items-center justify-between h-14 sm:h-16 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Link
            to={ROUTES.PORTAL}
            className="flex items-center min-w-0 min-h-11 rounded-md focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Inicio del portal de cliente"
          >
            <span className="hidden md:flex">
              <BrandLockup
                variant="horizontal"
                size="sm"
                subtitle={orgName ? `Portal · ${orgName}` : "Portal de Cliente"}
              />
            </span>
            <span className="md:hidden">
              <BrandLockup variant="icon" size="sm" />
            </span>
          </Link>
          {activeSection && (
            <span className="md:hidden text-body font-semibold text-foreground truncate ml-1">
              {activeSection}
            </span>
          )}
        </div>

        <nav aria-label="Navegación principal" className="hidden md:flex items-center gap-1">
          {PORTAL_DESKTOP_NAV_ITEMS.map((item) => {
            const isActive = isPortalNavItemActive(item.href, pathname);
            return (
              <Link
                key={item.href}
                to={item.href}
                aria-current={isActive ? "page" : undefined}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-body font-medium whitespace-nowrap transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring ${
                  isActive
                    ? "bg-accent/10 text-accent font-medium"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted"
                }`}
              >
                <item.icon className="size-4 shrink-0" aria-hidden="true" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <ThemeToggle />
          <div className="hidden sm:contents">
            <FeedbackButton />
          </div>
          <PortalNotificationsBell />
          <PortalUserMenu
            initials={initials}
            clienteName={clienteName}
            email={email}
            onSignOut={onSignOut}
            perfilRoute={ROUTES.PORTAL_PERFIL}
          />
        </div>
      </div>
    </header>
  );
}
