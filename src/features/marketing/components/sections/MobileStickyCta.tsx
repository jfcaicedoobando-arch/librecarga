import { useEffect, useState } from "react";
import { MarketingPrimaryCta } from "@/features/marketing/components/MarketingPrimaryCta";

/**
 * Barra inferior fija para móvil que aparece tras hacer scroll > 50% del viewport.
 * Sólo se renderiza en pantallas chicas (md:hidden).
 */
export function MobileStickyCta() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      const threshold = window.innerHeight * 0.5;
      setVisible(window.scrollY > threshold);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  if (!visible) return null;

  return (
    <div
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 px-4 pt-3 shadow-sticky-top backdrop-blur-md md:hidden"
      style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom, 0px))" }}
      role="region"
      aria-label="Acción rápida"
    >
      <MarketingPrimaryCta size="lg" className="w-full" />
    </div>
  );
}
