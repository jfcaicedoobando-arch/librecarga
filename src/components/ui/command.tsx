import * as React from "react";
import { type DialogProps } from "@radix-ui/react-dialog";
import { Command as CommandPrimitive } from "cmdk";
import { Search } from "lucide-react";

import { cn } from "@/lib/utils";
import { dialogSize } from "@/components/ui/dialog.tokens";
import { FIELD_HEIGHT_CLASS, TOUCH_OPTION_HEIGHT_CLASS } from "@/components/ui/field.tokens";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";

const Command = ({ ref, className, ...props }: React.ComponentPropsWithoutRef<typeof CommandPrimitive> & { ref?: React.Ref<React.ElementRef<typeof CommandPrimitive>> }) => (
  <CommandPrimitive
    ref={ref}
    className={cn(
      "flex h-full w-full flex-col overflow-hidden rounded-md bg-popover text-popover-foreground",
      className,
    )}
    {...props}
  />
);
Command.displayName = CommandPrimitive.displayName;

/**
 * R7-FIX1: `shouldFilter` se expone para que los buscadores con resultados ya
 * filtrados en el servidor (búsqueda global) no vuelvan a filtrar en el cliente
 * y oculten coincidencias válidas (folios, RFC, BL).
 *
 * `loop` permite que las flechas ↑/↓ den la vuelta al llegar al primer/último
 * resultado, para operar el buscador sin mouse.
 */
type CommandDialogProps = DialogProps & { shouldFilter?: boolean; loop?: boolean; inputLabel?: string; title?: string };

const CommandDialog = ({ children, shouldFilter, loop, inputLabel, title = "Búsqueda global", ...props }: CommandDialogProps) => {
  return (
    <Dialog {...props}>
      <DialogContent
        overlayClassName="animate-none duration-0 data-[state=open]:animate-none data-[state=closed]:animate-none"
        className={`overflow-hidden p-0 shadow-overlay animate-none duration-0 data-[state=open]:animate-none data-[state=closed]:animate-none ${dialogSize["2xl"]} top-[5%] sm:top-[12%] translate-y-0 data-[state=open]:top-[5%] sm:data-[state=open]:top-[12%]`}
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <DialogDescription className="sr-only">
          {title === "Búsqueda global" ? "Busca embarques, clientes, proveedores y facturas" : title}
        </DialogDescription>
        <Command shouldFilter={shouldFilter} loop={loop} label={inputLabel} className="[&_[cmdk-input-wrapper]]:pr-14 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group]:not([hidden])_~[cmdk-group]]:pt-0 [&_[cmdk-group]]:px-2 [&_[cmdk-input-wrapper]_svg]:h-5 [&_[cmdk-input-wrapper]_svg]:w-5 [&_[cmdk-input]]:h-12 [&_[cmdk-item]]:px-2 [&_[cmdk-item]]:py-3 [&_[cmdk-item]_svg]:h-5 [&_[cmdk-item]_svg]:w-5">

          {children}
        </Command>

      </DialogContent>
    </Dialog>
  );
};

const CommandInput = ({ ref, className, ...props }: React.ComponentPropsWithoutRef<typeof CommandPrimitive.Input> & { ref?: React.Ref<React.ElementRef<typeof CommandPrimitive.Input>> }) => (
  <div className="flex items-center border-b px-3 focus-within:ring-2 focus-within:ring-ring/40 focus-within:ring-inset" cmdk-input-wrapper="">
    <Search className="mr-2 size-4 shrink-0 opacity-50" aria-hidden="true" />
    <CommandPrimitive.Input
      ref={ref}
      className={cn(
        "flex w-full rounded-md bg-transparent py-3 text-base md:text-body outline-hidden placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50",
      FIELD_HEIGHT_CLASS,
        className,
      )}
      {...props}
    />
  </div>
);

CommandInput.displayName = CommandPrimitive.Input.displayName;

const CommandList = ({ ref, className, ...props }: React.ComponentPropsWithoutRef<typeof CommandPrimitive.List> & { ref?: React.Ref<React.ElementRef<typeof CommandPrimitive.List>> }) => (
  <CommandPrimitive.List
    ref={ref}
    className={cn("max-h-[min(60dvh,26rem)] overflow-y-auto overflow-x-hidden overscroll-contain scroll-py-2", className)}
    {...props}
  />
);

CommandList.displayName = CommandPrimitive.List.displayName;

const CommandEmpty = ({ ref, className, ...props }: React.ComponentPropsWithoutRef<typeof CommandPrimitive.Empty> & { ref?: React.Ref<React.ElementRef<typeof CommandPrimitive.Empty>> }) => (
  <CommandPrimitive.Empty ref={ref} className={cn("py-6 text-center text-body", className)} {...props} />
);

CommandEmpty.displayName = CommandPrimitive.Empty.displayName;

const CommandGroup = ({ ref, className, ...props }: React.ComponentPropsWithoutRef<typeof CommandPrimitive.Group> & { ref?: React.Ref<React.ElementRef<typeof CommandPrimitive.Group>> }) => (
  <CommandPrimitive.Group
    ref={ref}
    className={cn(
      "overflow-visible p-1 text-foreground [&_[cmdk-group-heading]]:sticky [&_[cmdk-group-heading]]:top-0 [&_[cmdk-group-heading]]:z-10 [&_[cmdk-group-heading]]:bg-popover [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-label [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wide [&_[cmdk-group-heading]]:text-muted-foreground",
      className,
    )}
    {...props}
  />
);

CommandGroup.displayName = CommandPrimitive.Group.displayName;

const CommandSeparator = ({ ref, className, ...props }: React.ComponentPropsWithoutRef<typeof CommandPrimitive.Separator> & { ref?: React.Ref<React.ElementRef<typeof CommandPrimitive.Separator>> }) => (
  <CommandPrimitive.Separator ref={ref} className={cn("-mx-1 h-px bg-border", className)} {...props} />
);
CommandSeparator.displayName = CommandPrimitive.Separator.displayName;

const CommandItem = ({ ref, className, ...props }: React.ComponentPropsWithoutRef<typeof CommandPrimitive.Item> & { ref?: React.Ref<React.ElementRef<typeof CommandPrimitive.Item>> }) => (
  <CommandPrimitive.Item
    ref={ref}
    className={cn(
      // Fila seleccionada: superficie azul MUY diluida + barra de acento a la
      // izquierda. Nunca fondo sólido: el texto secundario (gris apagado) debe
      // seguir siendo legible encima.
      "group relative flex cursor-default select-none items-center gap-2 rounded-md px-2 py-1.5 text-body outline-hidden transition-colors",
      TOUCH_OPTION_HEIGHT_CLASS,
      "before:absolute before:left-0 before:top-1 before:bottom-1 before:w-0.5 before:rounded-full before:bg-transparent before:transition-colors",
      "data-[selected=true]:bg-selection data-[selected=true]:text-selection-foreground data-[selected=true]:before:bg-accent",
      "data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50",
      className,
    )}
    {...props}
  />
);

CommandItem.displayName = CommandPrimitive.Item.displayName;

/** Pie del diálogo con las teclas de ayuda (navegar / abrir / cerrar). */
const CommandFooter = ({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex items-center justify-between gap-3 border-t bg-muted/40 px-3 py-2 text-label text-muted-foreground",
      className,
    )}
    {...props}
  >
    {children}
  </div>
);
CommandFooter.displayName = "CommandFooter";

/** Tecla individual dentro de `CommandFooter`. */
const CommandKey = ({ className, ...props }: React.HTMLAttributes<HTMLElement>) => (
  <kbd
    className={cn(
      "pointer-events-none inline-flex h-5 select-none items-center rounded border bg-background px-1.5 font-mono text-label font-medium text-muted-foreground",
      className,
    )}
    {...props}
  />
);
CommandKey.displayName = "CommandKey";

const CommandShortcut = ({ className, ...props }: React.HTMLAttributes<HTMLSpanElement>) => {
  return <span className={cn("ml-auto text-body-sm tracking-widest text-muted-foreground", className)} {...props} />;
};
CommandShortcut.displayName = "CommandShortcut";

export {
  Command,
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandFooter,
  CommandGroup,
  CommandItem,
  CommandKey,
  CommandShortcut,
  CommandSeparator,
};
