/**
 * v13.510.0 — Cableado del "modo buzón" del modal de captura: herencia de lo
 * declarado por operaciones, autocarga del CFDI, conceptos sugeridos y la
 * categoría contable fijada en COGS.
 *
 * Vive aparte para que el componente del diálogo se mantenga simple.
 */
import { useEffect, useRef } from "react";
import { useAutocargaEntrante } from "./useAutocargaEntrante";
import { useHerenciaEntrante } from "./useHerenciaEntrante";
import { useCategoriaCogsBuzon } from "./useCategoriaCogsBuzon";
import { usePrefillVinculosEntrante } from "./usePrefillVinculosEntrante";
import { useTcDofPorFecha } from "@/features/catalogos/hooks/useTcDofPorFecha";
import type { useNuevaFacturaProveedorForm } from "./useNuevaFacturaProveedorForm";
import type { CategoriaPresupuestoLite, EntranteParaCaptura } from "@/features/cxp/types";

interface Args {
  ctl: ReturnType<typeof useNuevaFacturaProveedorForm>;
  categorias: CategoriaPresupuestoLite[];
  entrante: EntranteParaCaptura | null | undefined;
  abierto: boolean;
}

export function useModoBuzonWiring({ ctl, categorias, entrante, abierto }: Args) {
  const autocarga = useAutocargaEntrante({
    entrante, abierto: abierto && !entrante?.propuesta, categorias,
    onCfdiParsed: ctl.handleCfdiParsed, onPdfParsed: ctl.handlePdfIaParsed,
  });

  useHerenciaEntrante({
    entrante, abierto,
    provIdActual: ctl.values.provId,
    notaActual: ctl.values.notas,
    onProveedor: (id, nombre) => ctl.handleProveedor(id, nombre),
    onNota: (nota) => ctl.handleChange("notas", nota),
  });

  const propuestaAplicada = useRef<string | null>(null);
  useEffect(() => {
    if (!abierto) propuestaAplicada.current = null;
    const p = entrante?.propuesta;
    if (!abierto || !p || propuestaAplicada.current === p.id) return;
    propuestaAplicada.current = p.id;
    ctl.handleChange("folio", p.folio);
    ctl.handleChange("emision", p.fecha);
    ctl.handleChange("moneda", p.moneda);
    ctl.handleChange("tc", String(p.tipoCambio));
    ctl.handleChange("subtotal", p.importe.toFixed(2));
    ctl.conceptosManuales.reemplazar([
      { descripcion: p.concepto, cantidad: 1, importe: p.importe, iva: 0, ieps: 0 },
    ]);
  }, [abierto, entrante, ctl]);

  const categoriaCogs = useCategoriaCogsBuzon({
    categorias,
    documentoId: entrante?.id ?? null,
    expediente: entrante?.expediente ?? null,
    abierto,
    categoriaActual: ctl.values.categoriaId,
    onCategoria: (id) => ctl.handleChange("categoriaId", id),
  });

  // Fix ELIMP00329: el importe pre-marcado debe ir en la moneda de la factura,
  // convertido con el T/C DOF de la emisión (igual que la marca manual).
  const { data: tcDof } = useTcDofPorFecha(
    ctl.values.emision || null,
    Boolean(abierto && ctl.values.emision), "fiscal",
  );

  const herencia = usePrefillVinculosEntrante({
    entrante, abierto, habilitado: entrante?.propuesta
      ? ctl.values.provId === entrante.propuesta.proveedor && ctl.values.moneda === entrante.propuesta.moneda
      : Boolean(ctl.values.provId),
    aplicarSugerencias: ctl.aplicarSugerencias,
    facturaMoneda: ctl.values.moneda,
    tc: tcDof ? { usdMxn: tcDof.usdMxn, eurMxn: tcDof.eurMxn } : null,
  });

  return { autocarga, categoriaCogs, herencia };
}
