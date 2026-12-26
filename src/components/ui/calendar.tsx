import * as React from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { DayPicker } from "react-day-picker";
import { es } from "react-day-picker/locale/es";

import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";

export type CalendarProps = React.ComponentProps<typeof DayPicker>;

const DAY_WIDTH = "w-[min(2.75rem,calc((90vw-2rem)/7))] md:w-9";

/**
 * El locale oficial de DayPicker incluye fechas y labels ARIA en español.
 * El de date-fns sólo traduce fechas, dejando navegación y selección en inglés.
 */
function Calendar({
  className, classNames, showOutsideDays = true, locale = es, ...props
}: CalendarProps) {
  return (
    <DayPicker
      locale={locale}
      showOutsideDays={showOutsideDays}
      className={cn("p-3", className)}
      classNames={{
        months: "relative flex flex-col gap-4 sm:flex-row",
        month: "space-y-4",
        // v13.389.2 — `captionLayout="dropdown"` renderizaba los <select>
        // nativos sin estilo junto al texto del mes. Padding horizontal evita
        // colisión en meses largos españoles (septiembre/noviembre/diciembre)
        // conservando `<nav aria-label="Barra de navegación">` en el DOM.
        month_caption: "flex h-11 md:h-9 items-center justify-center px-12 md:px-11 relative",
        caption_label: "inline-flex items-center gap-1 text-body font-medium capitalize",
        dropdowns: "flex items-center gap-1",
        dropdown_root:
          "relative inline-flex min-h-11 md:min-h-0 items-center rounded-md border border-input bg-background px-2 md:px-1.5 py-1 text-base md:text-body font-medium hover:bg-muted hover:text-foreground focus-within:ring-2 focus-within:ring-ring",
        dropdown: "absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 bg-popover text-popover-foreground",
        months_dropdown: "capitalize",
        nav: "z-10 pointer-events-none [&_button]:pointer-events-auto flex h-11 md:h-9 items-center absolute inset-x-0 top-0 justify-between",
        button_previous: cn(
          buttonVariants({ variant: "outline" }),
          "h-11 w-11 md:h-9 md:w-9 bg-transparent p-0 opacity-70 hover:opacity-100 hover:bg-muted hover:text-foreground hover:border-input",
        ),
        button_next: cn(
          buttonVariants({ variant: "outline" }),
          "h-11 w-11 md:h-9 md:w-9 bg-transparent p-0 opacity-70 hover:opacity-100 hover:bg-muted hover:text-foreground hover:border-input",
        ),
        month_grid: "w-full border-collapse",
        weekdays: "flex",
        weekday: cn("text-muted-foreground rounded-md font-normal text-label", DAY_WIDTH),
        week: "flex w-full mt-2",
        day: cn(
          "h-11 md:h-9 text-center text-body p-0 relative [&:has([aria-selected].day-range-end)]:rounded-r-md [&:has([aria-selected].day-outside)]:bg-accent/50 [&:has([aria-selected])]:bg-accent first:[&:has([aria-selected])]:rounded-l-md last:[&:has([aria-selected])]:rounded-r-md focus-within:relative focus-within:z-20",
          DAY_WIDTH,
        ),
        day_button: cn(
          buttonVariants({ variant: "ghost" }),
          "h-11 md:h-9 p-0 font-normal aria-selected:opacity-100 hover:bg-muted hover:text-foreground",
          DAY_WIDTH,
        ),
        range_end: "day-range-end",
        selected:
          "[&>button]:bg-primary [&>button]:text-primary-foreground [&>button]:hover:bg-primary [&>button]:hover:text-primary-foreground [&>button]:focus:bg-primary [&>button]:focus:text-primary-foreground",
        // VIS-20260908-02 + REM-VIS-02: el guard evalúa `aria-selected`/`data-selected`
        // en la celda (gridcell), nunca en el botón.
        today: [
          "[&:not([aria-selected='true']):not([data-selected='true'])>button]:ring-1",
          "[&:not([aria-selected='true']):not([data-selected='true'])>button]:ring-inset",
          "[&:not([aria-selected='true']):not([data-selected='true'])>button]:ring-primary",
          "[&:not([aria-selected='true']):not([data-selected='true'])>button]:text-primary",
          "[&:not([aria-selected='true']):not([data-selected='true'])>button]:font-semibold",
        ].join(" "),
        outside:
          "day-outside text-muted-foreground opacity-50 aria-selected:bg-accent/50 aria-selected:text-muted-foreground",
        // `day_button` ya aplica `disabled:opacity-50`; no duplicar aquí para evitar 0.25.
        disabled: "text-muted-foreground",
        range_middle: "aria-selected:bg-accent aria-selected:text-accent-foreground",
        hidden: "invisible",
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation }) => {
          if (orientation === "left") return <ChevronLeft className="size-4" aria-hidden="true" />;
          if (orientation === "right") return <ChevronRight className="size-4" aria-hidden="true" />;
          return <ChevronDown className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />;
        },
      }}
      {...props}
    />
  );
}
Calendar.displayName = "Calendar";

export { Calendar };
