/**
 * ConceptoDescripcionSelector — Combobox estricto del catálogo de productos.
 *
 * Antes: hardcoded `CONCEPTOS_COSTO_USD` con escape hatch de texto libre.
 * Ahora: solo permite productos activos del catálogo maestro
 * (`catalogo_claves_sat`). Al elegir, autocompleta descripción, tasa de IVA
 * y flag `aplica_iva` según el `tipo_iva` del producto.
 */
import { Button } from "@/components/ui/button";
import { esTipoIvaSat, TIPO_IVA_LABEL_CORTO } from "@/lib/financial/tipoIvaSat";
import type { ConceptoVentaCotizacion } from "@/features/cotizacion/types";
import { ProductoServicioSelect } from "./ProductoServicioSelect";
import { tasaDesdeTipoIva } from "@/features/cotizacion/hooks/useProductosCatalogo";

interface Props {
  concepto: ConceptoVentaCotizacion;
  index: number;
  actualizar: (index: number, campo: string, valor: string | number | boolean) => void;
}

export function ConceptoDescripcionSelector({ concepto, index, actualizar }: Props) {
  const actual = concepto.tipo_iva;
  const previo = concepto.iva_previo ?? actual;
  return (
    <>
      <ProductoServicioSelect
        value={concepto.descripcion}
        onSelect={(p) => {
          const tasa = tasaDesdeTipoIva(p.tipo_iva);
          actualizar(index, "descripcion", p.nombre);
          actualizar(index, "clave_sat", p.clave_sat);
          actualizar(index, "aplica_iva", tasa > 0);
          actualizar(index, "tasa_iva_aplicada", tasa);
          // El tratamiento fiscal explícito (incluye "No objeto de impuesto",
          // SAT 01) se guarda tal cual: no se puede inferir de la tasa 0.
          actualizar(index, "tipo_iva", p.tipo_iva);
          if (esTipoIvaSat(previo) && previo !== p.tipo_iva) actualizar(index, "iva_previo", previo);
          if (p.clave_unidad_sat) {
            actualizar(index, "unidad_medida", p.clave_unidad_sat);
          }
        }}
      />
      {esTipoIvaSat(concepto.iva_previo) && esTipoIvaSat(actual) && (
        <div className="mt-1 space-y-1 text-body-sm" role="alert">
          <p>El IVA anterior era {TIPO_IVA_LABEL_CORTO[concepto.iva_previo]}. Confirma el del catálogo o elige otro en IVA.</p>
          <Button type="button" size="sm" variant="outline" onClick={() => actualizar(index, "tipo_iva", actual)}>
            Confirmar {TIPO_IVA_LABEL_CORTO[actual]}
          </Button>
        </div>
      )}
    </>
  );
}
