/**
 * Helpers para drilldown accesible en filas de tabla y tarjetas mobile.
 *
 * Convención transversal (Decisión #7):
 * - `getRowHref` / `onRowClick` disponible en `DataTable` / `ResponsiveDataTable`.
 * - Fila `<tr>` / `<li>` conserva su rol semántico nativo con `<Link>` / `<button>` enfocable interno.
 * - Los controles internos (checkbox, botones, dropdown) llevan
 *   `data-no-row-nav` o `stopPropagation` para no chocar.
 */
import type { KeyboardEvent, MouseEvent } from "react";
import type { NavigateFunction } from "react-router";

const INTERACTIVE_SELECTOR =
  'button, a, input, select, textarea, [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="checkbox"], [role="switch"], [role="tab"], [data-no-row-nav]';

/** ¿El evento se originó en un control interactivo dentro de la fila? */
export function isInteractiveDescendant(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return !!target.closest(INTERACTIVE_SELECTOR);
}

/** ¿El evento se originó en un control interactivo anidado distinto al host? */
export function isNestedInteractive(target: EventTarget | null, host: Element): boolean {
  if (!(target instanceof Element)) return false;
  const match = target.closest(INTERACTIVE_SELECTOR);
  return !!match && match !== host;
}

/** Abre `href` en pestaña nueva si el modificador correspondiente está presente. */
export function shouldOpenInNewTab(e: MouseEvent): boolean {
  return e.metaKey || e.ctrlKey || e.button === 1 || e.shiftKey;
}

interface HandleRowClickOpts {
  href: string;
  navigate: NavigateFunction;
}

export function handleRowClick(e: MouseEvent, opts: HandleRowClickOpts) {
  if (isInteractiveDescendant(e.target)) return;
  if (e.defaultPrevented) return;
  if (shouldOpenInNewTab(e)) {
    e.preventDefault();
    window.open(opts.href, "_blank", "noopener,noreferrer");
    return;
  }
  // El segundo clic de un doble clic no debe agregar otra entrada mientras
  // el detalle carga. Los clics nuevos (y los asistivos con detail=0) siguen activos.
  if (e.button === 0 && !e.altKey && e.detail > 1) {
    e.preventDefault();
    return;
  }
  opts.navigate(opts.href);
}

export function handleRowKeyDown(e: KeyboardEvent, opts: HandleRowClickOpts) {
  if (isInteractiveDescendant(e.target)) return;
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    opts.navigate(opts.href);
  }
}

export function handleRowLinkClick(e: MouseEvent, opts: HandleRowClickOpts) {
  e.stopPropagation();
  if (e.defaultPrevented) return;
  if (shouldOpenInNewTab(e)) {
    e.preventDefault();
    window.open(opts.href, "_blank", "noopener,noreferrer");
    return;
  }
  if (e.button === 0 && !e.altKey) {
    e.preventDefault();
    if (e.detail <= 1) opts.navigate(opts.href);
  }
}

export function handleRowLinkAuxClick(e: MouseEvent, href: string) {
  if (e.button !== 1) return;
  e.preventDefault();
  e.stopPropagation();
  window.open(href, "_blank", "noopener,noreferrer");
}

export function handleRowLinkKeyDown(e: KeyboardEvent, opts: HandleRowClickOpts) {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    opts.navigate(opts.href);
  }
}

export function buildMobileLinkHandlers(href: string, navigate: NavigateFunction) {
  return {
    onClick: (e: MouseEvent) => {
      if (isNestedInteractive(e.target, e.currentTarget)) {
        e.preventDefault();
        return;
      }
      handleRowLinkClick(e, { href, navigate });
    },
    onAuxClick: (e: MouseEvent) => {
      if (!isNestedInteractive(e.target, e.currentTarget)) handleRowLinkAuxClick(e, href);
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (!isNestedInteractive(e.target, e.currentTarget)) handleRowLinkKeyDown(e, { href, navigate });
    },
  };
}
