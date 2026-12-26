import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-full border font-medium",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-transparent bg-secondary text-secondary-foreground",
        destructive: "border-transparent bg-destructive text-destructive-foreground",
        outline: "text-foreground",
        success: "border-transparent bg-success/15 text-success",
        warning: "border-transparent bg-warning/15 text-warning",
        info: "border-transparent bg-info/15 text-info",
        neutral: "border-transparent bg-muted text-muted-foreground",
      },
      // Ola 7 · Lote A — reemplaza los ~12 sitios con `text-2xs h-4 px-1.5` inline.
      size: {
        default: "px-2 py-0.5 text-label",
        xs: "px-1.5 py-0 text-2xs h-4",
        sm: "px-2 py-0 text-label h-5",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

const Badge = ({ ref, className, variant, size, ...props }: BadgeProps & { ref?: React.Ref<HTMLDivElement> }) => (
    <div ref={ref} className={cn(badgeVariants({ variant, size }), className)} {...props} />
  );
Badge.displayName = "Badge";

export { Badge, badgeVariants };
