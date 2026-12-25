import { ScrollableTabsList } from "@/components/shared/ScrollableTabsList";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { Button } from "@/components/ui/button";
import { Tabs, TabsTrigger } from "@/components/ui/tabs";
import { requiresConnection, type Overview } from "./bridge";

const sections = ["Configuración", "Equivalencias", "Movimientos", "Historial", "Conciliación"];

export function Navigation({ connected, activeValue = "Configuración" }: { connected: boolean; activeValue?: string }) {
  return (
    <ScrollableTabsList variant="seccion" activeValue={activeValue}>
      {sections.map((name) => (
        <TabsTrigger
          variant="seccion"
          key={name}
          value={name}
          disabled={!connected && requiresConnection(name)}
        >
          {name}
        </TabsTrigger>
      ))}
    </ScrollableTabsList>
  );
}

export function BridgeError({ tab, setTab, data, error, retry, first, page }: {
  tab: string;
  setTab: (value: string) => void;
  data?: Overview;
  error: Error;
  retry: () => void;
  first: () => void;
  page: number;
}) {
  return (
    <div className="space-y-4">
      <Tabs value={tab} onValueChange={setTab}>
        <Navigation connected={!!data?.link} activeValue={tab} />
      </Tabs>
      <ErrorStateInline
        title="No se pudo consultar LibrePaq"
        message={error.message}
        onRetry={retry}
      />
      {page > 0 && <Button variant="outline" size="sm" onClick={first}>Primera página</Button>}
    </div>
  );
}
