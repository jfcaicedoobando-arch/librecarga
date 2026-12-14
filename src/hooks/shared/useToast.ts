/** Compatibilidad con las vistas que llaman toast({ title, description, variant }). */
import type { ReactNode } from "react";
import { dismissToast, emitirAvisoCompatible } from "@/lib/ui/appFeedback.notices";
import type { ErrorReport } from "@/lib/ui/errorReport";

type Variant = "default" | "destructive" | "warning" | "success";

interface LegacyToastProps {
  title?: ReactNode;
  description?: ReactNode;
  variant?: Variant;
  duration?: number;
  /** Payload de debug — abre el ErrorDetailsDialog desde la acción "Ver detalles". */
  debug?: ErrorReport;
  // Otras props legacy se ignoran silenciosamente.
  [key: string]: unknown;
}

function toReactString(node: ReactNode): string | undefined {
  if (node == null || typeof node === "boolean") return undefined;
  if (typeof node === "string" || typeof node === "number") return String(node);
  // Para nodos JSX caemos a undefined; los call sites del proyecto pasan strings.
  return undefined;
}

function toast(props: LegacyToastProps) {
  const { title, description, variant = "default", duration, debug } = props;
  const id = emitirAvisoCompatible({
    variant, title: toReactString(title) ?? "", description: toReactString(description), duration, debug,
  });

  return {
    id: String(id),
    dismiss: () => dismissToast(id),
    update: () => {
      /* no-op: sonner gestiona el ciclo de vida. */
    },
  };
}

function useToast() {
  return {
    toast,
    dismiss: dismissToast,
    toasts: [],
  };
}

export { useToast, toast };
