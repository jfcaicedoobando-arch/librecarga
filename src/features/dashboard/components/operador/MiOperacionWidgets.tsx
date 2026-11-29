/**
 * Sub-componentes presentacionales de `MiOperacionSection`.
 * Extraídos para mantener el contenedor ≤200 líneas (Power of 10).
 */
import { ArrowRight, type LucideIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ListSkeleton } from "@/components/shared/states/ListSkeleton";

interface WidgetCardProps {
  icon: LucideIcon;
  title: string;
  count: number;
  empty: string;
  isLoading: boolean;
  iconClass: string;
  children: React.ReactNode;
}

export function WidgetCard({
  icon: Icon,
  title,
  count,
  empty: _empty,
  isLoading,
  iconClass,
  children,
}: WidgetCardProps) {
  if (!isLoading && count === 0) return null;
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle as="h3" className="flex items-center gap-2">
          <Icon className={`h-4 w-4 ${iconClass}`} aria-hidden="true" />
          <span>{title}</span>
          {!isLoading && count > 0 && (
            <Badge
              variant="secondary"
              aria-label={`${count} elemento${count === 1 ? "" : "s"}`}
              className="ml-auto text-label"
            >
              {count}
            </Badge>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-1" aria-busy={isLoading || undefined}>
        {isLoading
          ? <ListSkeleton rows={3} />
          : children}
      </CardContent>
    </Card>
  );
}

interface RowProps {
  onClick: () => void;
  badge: string;
  badgeClass: string;
  title: string;
  subtitle: string;
}

export function Row({ onClick, badge, badgeClass, title, subtitle }: RowProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full min-h-11 items-center gap-3 rounded-lg border p-2.5 text-left cursor-pointer hover:bg-muted/50 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span
        className={`shrink-0 min-w-[2.25rem] h-8 px-2 rounded-md flex items-center justify-center text-body-sm font-bold text-primary-foreground ${badgeClass}`}
      >
        {badge}
      </span>
      <span className="min-w-0 flex-1 block">
        <span className="block text-body font-medium text-foreground truncate">{title}</span>
        <span className="block text-body-sm text-muted-foreground truncate">{subtitle}</span>
      </span>
      <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
    </button>
  );
}
