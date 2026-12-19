/**
 * Tab "Comercial" en /configuracion (por organización).
 * Permite definir la meta de facturación mensual en MXN usada en el Dashboard de Dirección.
 */
import { useEffect, useRef, useState } from "react";
import { Save, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/shared/FormField";
import { useConfiguracion, useConfigValue, useUpdateConfiguracion } from "@/features/configuracion/hooks/useConfiguracion";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { formatCurrency } from "@/lib/formatters/numbers";
import {
  META_FACTURACION_CATEGORIA,
  META_FACTURACION_CLAVE,
  normalizarMetaFacturacion,
} from "@/features/configuracion/domain/metaFacturacion";

export default function TabComercial() {
  const { organizationId } = useOrgActiva();
  const { isSuccess } = useConfiguracion();
  const valorGuardado = useConfigValue<unknown>(META_FACTURACION_CATEGORIA, META_FACTURACION_CLAVE, null);
  const metaActual = normalizarMetaFacturacion(valorGuardado);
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
    setCaptura(metaActual !== null ? String(metaActual) : "");
    setInitialized(true);
  }, [organizationId, isSuccess, metaActual, initialized]);

  const limpio = captura.trim();
  const numero = Number(limpio);
  const error = !initialized
    ? undefined
    : limpio !== "" && (!Number.isFinite(numero) || numero <= 0)
      ? "Captura un monto mayor a cero o déjalo vacío para quitar la meta."
      : undefined;

  const siguienteValor = limpio === "" ? null : numero;
  const sinCambios = siguienteValor === metaActual;
  const valido = initialized && !error && !sinCambios;

  const guardar = (valor: number | null) => {
    updateConfig.mutate(
      [{ categoria: META_FACTURACION_CATEGORIA, clave: META_FACTURACION_CLAVE, valor }],
      { onSuccess: () => { if (valor === null) setCaptura(""); } },
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Meta de facturación mensual</CardTitle>
        <CardDescription>
          Define la meta mensual en pesos mexicanos (MXN) para mostrar el avance en el Dashboard de Dirección.
          Si la dejas vacía, la tarjeta ocultará la barra de progreso.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="p-3 rounded-lg border max-w-sm">
          <FormField
            label="Meta mensual (MXN)"
            hint={metaActual !== null ? `Actual: ${formatCurrency(metaActual, "MXN")}` : "Sin meta configurada"}
            error={error}
          >
            <Input
              name="metaFacturacion"
              type="number"
              inputMode="numeric"
              min={1}
              step={50000}
              placeholder="Ej. 5500000"
              aria-invalid={Boolean(error) || undefined}
              value={captura}
              onChange={(e) => setCaptura(e.target.value)}
              className="w-48 tabular-nums"
            />
          </FormField>
        </div>

        <div className="flex flex-wrap justify-end gap-2 pt-2">
          {metaActual !== null && (
            <Button
              type="button"
              variant="outline"
              onClick={() => guardar(null)}
              disabled={updateConfig.isPending}
              className="min-h-11 sm:min-h-9"
            >
              <Trash2 className="h-4 w-4 mr-2" aria-hidden="true" /> Quitar meta
            </Button>
          )}
          <Button
            type="button"
            onClick={() => guardar(siguienteValor)}
            disabled={updateConfig.isPending || !valido}
            className="min-h-11 sm:min-h-9"
          >
            <Save className="h-4 w-4 mr-2" aria-hidden="true" /> Guardar meta
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
