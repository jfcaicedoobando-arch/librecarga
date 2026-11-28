import type { CfdiXmlMeta } from "@/lib/domain/cfdiXmlMeta";

export interface ProveedorDetectado {
  id: string;
  nombre: string;
}

export function datosDeclarados(datos: {
  meta: CfdiXmlMeta | null;
  proveedorManual?: ProveedorDetectado | null;
  proveedorDetectado: ProveedorDetectado | null;
  montoManual?: number | null;
  monedaManual?: string;
}) {
  const { meta, proveedorManual, proveedorDetectado, montoManual, monedaManual } = datos;
  const proveedor = proveedorManual === undefined ? proveedorDetectado : proveedorManual;
  const montoXml = meta?.subTotal != null && meta.subTotal > 0 ? meta.subTotal : meta?.total;
  const montoDeclarado = montoManual === undefined ? montoXml ?? null : montoManual;
  const monedaDeclarada = monedaManual ?? (meta?.moneda || "MXN");
  return { proveedor, montoDeclarado, monedaDeclarada };
}
