/**
 * Tab "Compras" en /configuracion (por organización).
 *
 * FP-000221: el aviso de aprobación de facturas de proveedor prometía que el
 * monto máximo autorizable sin respaldo de embarque se ajustaba aquí, pero la
 * pantalla no existía. Este tab expone la clave
 * `compras.umbral_aprobacion_sin_vinculo` que lee
 * `public.cxp_umbral_sin_vinculo` (por defecto 50,000 MXN).
 */
import { useEffect, useRef, useState } from "react";
import { Save } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/shared/FormField";
import { useConfiguracion, useConfigValue, useUpdateConfiguracion } from "@/features/configuracion/hooks/useConfiguracion";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import {
  esUmbralValido,
  UMBRAL_APROBACION_SIN_VINCULO_DEFAULT,
} from "@/features/configuracion/domain/comprasUmbral";

export default function TabCompras() {
  const { organizationId } = useOrgActiva();
  const { isSuccess } = useConfiguracion();
  const umbralActual = useConfigValue<number>(
    "compras",
    "umbral_aprobacion_sin_vinculo",
    UMBRAL_APROBACION_SIN_VINCULO_DEFAULT,
  );
  const updateConfig = useUpdateConfiguracion();

  const [captura, setCaptura] = useState("");
  const [initialized, setInitialized] = useState(false);
  const prevOrgRef = useRef(organizationId);

  useEffect(() => {
    if (prevOrgRef.current !== organizationId) {
      prevOrgRef.current = organizationId;
      setCaptura("");
      setInitialized(false);
      return;
    }
    if (!isSuccess || initialized) return;
    setCaptura(String(umbralActual));
    setInitialized(true);
  }, [organizationId, isSuccess, umbralActual, initialized]);

  const umbral = Number(captura);
  const valido = initialized && captura.trim() !== "" && esUmbralValido(umbral);
  const error = !initialized || valido ? undefined : "Captura un monto mayor o igual a cero.";

  const handleGuardar = () => {
    if (!valido) return;
    updateConfig.mutate([
      { categoria: "compras", clave: "umbral_aprobacion_sin_vinculo", valor: umbral },
    ]);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Aprobación de facturas de proveedor</CardTitle>
        <CardDescription>
          Monto máximo (en pesos) que se puede aprobar cuando la factura es un costo de
          embarque y todavía no está ligada al embarque ni a sus costos. Los gastos de
          administración y de ventas no requieren esa liga: sólo se les pide la
          justificación del gasto.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="p-3 rounded-lg border max-w-sm">
          <FormField
            label="Monto máximo sin liga a embarque (MXN)"
            hint="Arriba de este monto se pide vincular la factura al embarque o a sus costos"
            error={error}
          >
            <Input
              name="umbralAprobacion"
              type="number"
              inputMode="numeric"
              min={0}
              step={1000}
              aria-invalid={Boolean(error) || undefined}
              value={captura}
              onChange={(e) => setCaptura(e.target.value)}
              className="w-40"
            />
          </FormField>
        </div>

        <div className="flex justify-end pt-2">
          <Button onClick={handleGuardar} disabled={updateConfig.isPending || !valido}>
            <Save className="h-4 w-4 mr-2" /> Guardar monto
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
