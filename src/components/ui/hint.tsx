import { Children, cloneElement, isValidElement, useState, type ReactElement, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface HintProps {
  /** Texto de ayuda. Si viene vacío, se renderiza el hijo sin tooltip. */
  label?: ReactNode;
  /** Elemento disparador (debe aceptar ref: elemento nativo, Button, Badge…). */
  children: ReactElement;
  side?: "top" | "right" | "bottom" | "left";
  /** Retardo antes de mostrar el tooltip (ms). */
  delayDuration?: number;
  className?: string;
  /** Mantiene cerrado el tooltip sin desmontar el hijo ni perder foco/refs. */
  suppressed?: boolean;
}

const NON_FOCUSABLE_TAGS = new Set(["span", "div", "p", "svg"]);
const FOCUSABLE_TAGS = new Set(["button", "a", "input", "select", "textarea"]);

function hasFocusableDescendant(node: ReactNode): boolean {
  for (const item of Children.toArray(node)) {
    if (!isValidElement<{ children?: ReactNode; disabled?: boolean; tabIndex?: number }>(item)) continue;
    if (item.props.disabled) continue;
    const isInteractive =
      (typeof item.type === "string" && FOCUSABLE_TAGS.has(item.type))
      || item.type === Button
      || (typeof item.props.tabIndex === "number" && item.props.tabIndex >= 0);
    if (isInteractive || hasFocusableDescendant(item.props.children)) return true;
  }
  return false;
}

function makeKeyboardFocusable(child: ReactElement): ReactElement {
  if (!isValidElement<{ tabIndex?: number; disabled?: boolean; className?: string; children?: ReactNode }>(child)) {
    return child;
  }
  const isNonFocusable =
    (typeof child.type === "string" && NON_FOCUSABLE_TAGS.has(child.type)) || child.type === Badge;
  if (
    !isNonFocusable
    || child.props.tabIndex !== undefined
    || child.props.disabled
    || hasFocusableDescendant(child.props.children)
  ) {
    return child;
  }
  return cloneElement(child, {
    tabIndex: 0,
    className: cn(
      child.props.className,
      "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring rounded-xs",
    ),
  });
}

/**
 * Reemplazo accesible del atributo nativo `title=` (Ola de accesibilidad).
 *
 * `title` nativo no es accesible: no aparece en móvil, no se puede leer con
 * teclado en muchos navegadores y los lectores de pantalla lo duplican o lo
 * ignoran. `Hint` usa el Tooltip de Radix (visible con foco de teclado y
 * hover) y mantiene el nombre accesible en el propio elemento vía
 * `aria-label` cuando es un control sin texto visible.
 */
export function Hint({
  label,
  children,
  side = "top",
  delayDuration = 200,
  className,
  suppressed = false,
}: HintProps) {
  const [open, setOpen] = useState(false);
  if (label === undefined || label === null || label === "") return children;
  const visible = open && !suppressed;
  const trigger = makeKeyboardFocusable(children);
  return (
    <Tooltip
      delayDuration={delayDuration}
      open={visible}
      onOpenChange={(next) => {
        setOpen(suppressed ? false : next);
      }}
    >
      <TooltipTrigger asChild>{trigger}</TooltipTrigger>
      <TooltipContent side={side} className={className}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}
