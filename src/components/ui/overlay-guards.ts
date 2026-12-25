/**
 * Guardas compartidas para overlays Radix (`DialogContent` y `SheetContent`).
 * Evitan que interactuar con toasts de Sonner o pulsar Escape con un
 * Popover/Select abierto cierre el modal o panel contenedor.
 */
export const isEventInsideSonnerToaster = (event: { target: EventTarget | null }): boolean => {
  const target = event.target as Element | null;
  return !!target?.closest?.("[data-sonner-toaster]");
};

export const hasOpenInteractivePopper = (): boolean => {
  if (typeof document === "undefined") return false;
  if (document.querySelector('[role="listbox"][data-state="open"]')) return true;
  const wrappers = document.querySelectorAll("[data-radix-popper-content-wrapper]");
  for (const wrapper of wrappers) {
    // Los Tooltip usan Popper pero no son popovers interactivos: no deben bloquear Escape.
    if (!wrapper.querySelector('[role="tooltip"]')) return true;
  }
  return false;
};
