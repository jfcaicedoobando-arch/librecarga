/**
 * Bottom navigation bar para el portal de cliente en mobile.
 * Sticky bottom, oculta en md+, respeta safe-area-inset-bottom (notch iPhone).
 */
import { Link, useLocation } from "react-router";
import { PORTAL_NAV_ITEMS, isPortalNavItemActive } from "./portalNav";

export function PortalBottomNav() {
  const { pathname } = useLocation();

  return (
    <nav
      className="md:hidden fixed bottom-0 inset-x-0 z-header border-t bg-card/95 backdrop-blur-sm supports-[backdrop-filter]:bg-card/80 pb-[env(safe-area-inset-bottom)]"
      aria-label="Navegación principal"
    >
      <ul className="grid grid-cols-5">
        {PORTAL_NAV_ITEMS.map((item) => {
          const isActive = isPortalNavItemActive(item.href, pathname);
          const Icon = item.icon;
          return (
            <li key={item.href} className="flex">
              <Link
                to={item.href}
                className={`relative flex flex-col items-center justify-center gap-1 py-2 px-1 text-label transition-colors w-full min-h-[56px] min-w-[44px] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${
                  isActive
                    ? "text-accent font-semibold"
                    : "text-muted-foreground font-medium hover:text-foreground"
                }`}
                aria-current={isActive ? "page" : undefined}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-accent"
                  />
                )}
                <span
                  className={`flex h-7 w-11 items-center justify-center rounded-full transition-colors ${
                    isActive ? "bg-accent/15" : ""
                  }`}
                >
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="leading-none truncate max-w-full text-center">{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
