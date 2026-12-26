import { useEffect, useRef, type RefObject } from "react";

/**
 * Devuelve el foco al `<input>` al cerrar un popover de picker (evitando
 * caer en el botón icono `tabIndex={-1}`), sin robar el foco si el usuario
 * hizo clic fuera ni disparar `onInteractOutside` si ya se reabrió.
 */
export function usePopoverCloseAutoFocus(
  isOpen: boolean,
  inputRef: RefObject<HTMLInputElement | null>,
) {
  const openRef = useRef(isOpen);
  useEffect(() => {
    openRef.current = isOpen;
  }, [isOpen]);

  return (event: Event) => {
    event.preventDefault();
    if (openRef.current) return;
    const active = document.activeElement;
    const enTriggerPropio = active instanceof HTMLElement
      && active.getAttribute("tabindex") === "-1"
      && Boolean(inputRef.current?.closest('[role="group"]')?.contains(active));
    if (!active || active === document.body || enTriggerPropio) {
      inputRef.current?.focus();
    }
  };
}
