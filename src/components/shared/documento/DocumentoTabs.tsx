/**
 * Pestañas de un documento financiero sincronizadas con la URL (`?tab=`),
 * para que cada sección sea enlazable y sobreviva a un refresh.
 */
import { useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DetailTabLabel } from "@/components/shared/DetailTabLabel";
import { ScrollableTabsList } from "@/components/shared/ScrollableTabsList";
import { cn } from "@/lib/utils";

export interface DocumentoTabItem {
  id: string;
  label: string;
  /** Contador opcional a la derecha del label (ej. # de pagos). */
  count?: number;
  content: ReactNode;
  /** Conserva estado/guardados al salir de una pestaña ya visitada; no monta pestañas nunca abiertas. */
  keepMounted?: boolean;
}

interface Props {
  tabs: DocumentoTabItem[];
  /** Nombre del parámetro en la URL. */
  param?: string;
  className?: string;
  multilinea?: boolean;
}

export function DocumentoTabs({ tabs, param = "tab", className, multilinea }: Props) {
  const [searchParams, setSearchParams] = useSearchParams();
  const fromUrl = searchParams.get(param);
  const activo = tabs.some((t) => t.id === fromUrl) ? (fromUrl as string) : tabs[0]?.id;

  const [visitadas, setVisitadas] = useState<string[]>([]);
  const conservarActiva = tabs.some((t) => t.id === activo && t.keepMounted);
  useEffect(() => {
    if (conservarActiva && activo) setVisitadas((prev) => prev.includes(activo) ? prev : [...prev, activo]);
  }, [activo, conservarActiva]);

  const onChange = (value: string) => {
    const next = new URLSearchParams(searchParams);
    next.set(param, value);
    setSearchParams(next, { replace: true });
  };

  if (tabs.length === 0) return null;

  const triggerNodes = tabs.map((t) => (
    <TabsTrigger
      key={t.id}
      value={t.id}
      variant={multilinea ? "seccion" : "default"}
      className="shrink-0"
    >
      <DetailTabLabel count={t.count}>{t.label}</DetailTabLabel>
    </TabsTrigger>
  ));

  return (
    <Tabs value={activo} onValueChange={onChange} className={cn("w-full", className)}>
      {multilinea ? (
        <TabsList
          variant="seccion"
          className="flex h-auto w-full max-w-full flex-wrap justify-start gap-1"
        >
          {triggerNodes}
        </TabsList>
      ) : (
        <ScrollableTabsList
          activeValue={activo ?? ""}
          className="flex w-full max-w-full justify-start gap-1 whitespace-nowrap"
        >
          {triggerNodes}
        </ScrollableTabsList>
      )}

      {tabs.map((t) => (
        <TabsContent
          key={t.id}
          value={t.id}
          className="mt-4 space-y-4"
          forceMount={t.keepMounted && (t.id === activo || visitadas.includes(t.id)) ? true : undefined}
          {...(t.keepMounted ? { hidden: t.id !== activo } : {})}
        >
          {t.content}
        </TabsContent>
      ))}
    </Tabs>
  );
}
