import { Link } from "react-router";
import { ChevronRight } from "lucide-react";

export interface PortalCrumb {
  label: string;
  href: string;
}

interface Props {
  breadcrumbs: PortalCrumb[];
}

export function PortalBreadcrumbsBar({ breadcrumbs }: Props) {
  if (breadcrumbs.length <= 1) return null;
  return (
    <nav aria-label="Migas de pan" className="border-b bg-muted/30">
      <ol className="max-w-screen-2xl mx-auto px-4 sm:px-6 py-2 flex items-center gap-1 overflow-hidden text-body-sm text-muted-foreground">
        {breadcrumbs.map((crumb, i) => {
          const isLast = i === breadcrumbs.length - 1;
          return (
            <li key={crumb.href} className="flex items-center gap-1 min-w-0">
              {i > 0 && <ChevronRight aria-hidden="true" className="h-3 w-3 shrink-0" />}
              {isLast ? (
                <span aria-current="page" className="text-foreground font-medium truncate">
                  {crumb.label}
                </span>
              ) : (
                <Link
                  to={crumb.href}
                  className="hover:text-foreground transition-colors rounded-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring truncate"
                >
                  {crumb.label}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
