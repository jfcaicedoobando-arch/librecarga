import { useEffect, type ComponentProps } from "react";
import { TabsList } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { revelarElementoHorizontal } from "./utils/revelarElementoHorizontal";
import { useHorizontalScrollEdges } from "./dataTable/useHorizontalScrollEdges";

type Props = Omit<ComponentProps<typeof TabsList>, "ref"> & { activeValue: string };

export function ScrollableTabsList({ activeValue, className, ...props }: Props) {
  const { ref, atStart, atEnd, overflowing } = useHorizontalScrollEdges<HTMLDivElement>();

  useEffect(() => {
    const list = ref.current;
    if (!list) return;

    const reveal = () => {
      const active = list.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      if (active) revelarElementoHorizontal(list, active);
    };

    reveal();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(reveal);
    observer.observe(list);
    return () => observer.disconnect();
  }, [activeValue, ref]);

  return (
    <div className="relative max-w-full">
      <TabsList
        {...props}
        ref={ref}
        className={cn(
          "h-auto max-w-full justify-start overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
          className,
        )}
      />
      {overflowing && !atStart && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-6 rounded-l-md bg-linear-to-r/srgb from-background/90 to-transparent"
        />
      )}
      {overflowing && !atEnd && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-6 rounded-r-md bg-linear-to-l/srgb from-background/90 to-transparent"
        />
      )}
    </div>
  );
}
