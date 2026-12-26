import * as React from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";

import { cn } from "@/lib/utils";

function Popover(props: React.ComponentProps<typeof PopoverPrimitive.Root>) {
  // Radix Portal 1.3 monta de inmediato. Si ambos empiezan abiertos, Dialog
  // oculta el popover con aria-hidden y captura Escape. La ref difiere sólo
  // ese montaje hasta que el diálogo se haya registrado, sin temporizadores.
  const [pending, setPending] = React.useState(() => props.open ?? props.defaultOpen ?? false);
  if (pending) return <template ref={(node) => { if (node) setPending(false); }} />;
  return <PopoverPrimitive.Root {...props} />;
}

const PopoverTrigger = PopoverPrimitive.Trigger;

const PopoverAnchor = PopoverPrimitive.Anchor;

const PopoverContent = ({
  ref,
  className,
  align = "center",
  sideOffset = 4,
  collisionPadding = 12,
  onEscapeKeyDown,
  onWheel,
  ...props
}: React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Content> & {
  ref?: React.Ref<React.ElementRef<typeof PopoverPrimitive.Content>>;
}) => (
  <PopoverPrimitive.Portal>
    <PopoverPrimitive.Content
      ref={ref}
      align={align}
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
      onEscapeKeyDown={(event) => {
        event.stopPropagation();
        onEscapeKeyDown?.(event);
      }}
      onWheel={(event) => {
        event.stopPropagation();
        onWheel?.(event);
      }}
      className={cn(
        "z-overlay pointer-events-auto w-72 max-w-[90vw] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto overscroll-contain rounded-md border border-border bg-popover p-4 text-popover-foreground shadow-overlay outline-hidden data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
        className,
      )}
      {...props}
      style={{ transformOrigin: "var(--radix-popover-content-transform-origin)", ...props.style }}
    />
  </PopoverPrimitive.Portal>
);
PopoverContent.displayName = PopoverPrimitive.Content.displayName;

export { Popover, PopoverTrigger, PopoverAnchor, PopoverContent };
