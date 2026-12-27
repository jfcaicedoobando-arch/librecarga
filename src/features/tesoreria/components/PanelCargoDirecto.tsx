import { Button } from "@/components/ui/button";

export function PanelCargoDirecto({ revisar, abierto }: { revisar: () => void; abierto: boolean }) {
  return (
    <div className="space-y-2 border-t pt-3 text-body-sm">
      <p>Comisión o IVA bancario con soporte. Revisa la póliza en LibrePaq antes de conciliar. Evita registrar otro pago.</p>
      <Button type="button" variant="outline" size="sm" aria-expanded={abierto} onClick={revisar}>
        {abierto ? "Volver al cargo directo" : "Revisar asociación a un pago"}
      </Button>
    </div>
  );
}
