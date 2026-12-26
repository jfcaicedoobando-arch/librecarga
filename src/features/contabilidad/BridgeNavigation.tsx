import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { requiresConnection, type Overview } from "./bridge";

const sections = ["Configuración", "Equivalencias", "Movimientos", "Excepciones", "Historial", "Conciliación"];
export function Navigation({ connected }: { connected: boolean }) {
  return (
    <div className="overflow-auto">
      <TabsList variant="underline">
        {sections.map((name) => (
          <TabsTrigger
            variant="underline"
            key={name}
            value={name}
            disabled={!connected && requiresConnection(name)}
          >
            {name}
          </TabsTrigger>
        ))}
      </TabsList>
    </div>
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
    <div className="space-y-3">
      <Tabs value={tab} onValueChange={setTab}>
        <Navigation connected={!!data?.link} />
      </Tabs>
      <ErrorStateInline message={error.message} onRetry={retry} />
      {page > 0 && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={first}>Primera página</Button>
        </div>
      )}
    </div>
  );
}
