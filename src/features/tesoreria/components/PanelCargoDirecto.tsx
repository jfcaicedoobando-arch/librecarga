import { Button } from "@/components/ui/button";

export function PanelCargoDirecto({ revisar }: { revisar: () => void }) {
  return (
    <div className="space-y-2 border-t pt-3 text-body-sm">
      <p>Comisión o IVA bancario con soporte. Revisa la póliza en LibrePaq antes de conciliar. Evita registrar otro pago.</p>
      <Button variant="outline" size="sm" onClick={revisar}>Revisar asociación a un pago</Button>
    </div>
  );
}
